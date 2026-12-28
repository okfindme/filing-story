import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { cleanDataset, parseAndClean, MAX_BYTES, MAX_FILINGS } from '../js/clean.js';
import { formatMoney, parseDate, dateToFY } from '../js/format.js';
import { buildVerdict, buildKeyFigures, describeFiling } from '../js/story.js';

const sampleText = readFileSync(new URL('../data/sample.json', import.meta.url), 'utf8');
const sampleData = JSON.parse(sampleText);

describe('sample dataset cleaning (DESIGN.md section 6.7)', () => {
  const { ok, result } = cleanDataset(sampleData);

  it('parses cleanly and matches expected company and note', () => {
    assert.equal(ok, true);
    assert.equal(result.company, 'Tarangini Packaging Private Limited');
    assert.equal(result.datasetNote, 'This company and every figure are made up.');
  });

  it('matches exact revenue and profit values in crores for every year', () => {
    const expected = [
      ['2016-17', 0.184, -0.031],
      ['2017-18', 0.964, 0.041],
      ['2018-19', 2.147, 0.182],
      ['2019-20', 1.983, -0.226],
      ['2020-21', null, null],
      ['2021-22', 4.129, 0.298],
      ['2022-23', 6.380, 0.540],
      ['2023-24', 8.910, 0.770],
      ['2024-25', 11.246, 1.023],
    ];

    assert.equal(result.accountsSeries.length, expected.length);
    for (let i = 0; i < expected.length; i++) {
      const [fy, expRev, expProf] = expected[i];
      const actual = result.accountsSeries[i];
      assert.equal(actual.financial_year, fy);
      if (expRev === null) {
        assert.equal(actual.revenue_inr, null);
        assert.equal(actual.profit_inr, null);
        assert.equal(actual.hasAccounts, false);
      } else {
        assert.equal(actual.revenue_inr, Math.round(expRev * 1e7), `Revenue mismatch for ${fy}`);
        assert.equal(actual.profit_inr, Math.round(expProf * 1e7), `Profit mismatch for ${fy}`);
      }
    }
  });

  it('merges duplicate S1081 after normalising date formats', () => {
    const note = result.dataNotes.find((n) => n.type === 'duplicate');
    assert.ok(note);
    assert.deepEqual(note.filingIds, ['S1081']);
    const matches = result.activeAccounts.filter((a) => a.id === 'S1081');
    assert.equal(matches.length, 1);
    assert.equal(matches[0].filed, '2019-10-29');
  });

  it('uses revised accounts S1171 over S1166 and records delta', () => {
    const note = result.dataNotes.find((n) => n.type === 'revision');
    assert.ok(note);
    assert.deepEqual(note.filingIds, ['S1166', 'S1171']);
    assert.match(note.action, /\+₹10 lakh/);
    assert.match(note.action, /-₹1\.7 lakh/);
  });

  it('corrects S1239 unit from lakhs to crores for both revenue and profit', () => {
    const s1239 = result.activeAccounts.find((a) => a.id === 'S1239');
    assert.ok(s1239.unitCorrection);
    assert.equal(s1239.unitCorrection.fromUnit, 'lakhs');
    assert.equal(s1239.unitCorrection.toUnit, 'crores');
    assert.equal(s1239.revenue_inr, 89100000);
    assert.equal(s1239.profit_inr, 7700000);
    // Ensure 2024-25 is NOT spuriously flagged after S1239 correction
    const s1266 = result.activeAccounts.find((a) => a.id === 'S1266');
    assert.equal(s1266.unitSuspect, false);
  });

  it('flags loan repayment dated before registration without altering dates', () => {
    const note = result.dataNotes.find((n) => n.type === 'loan_date_conflict');
    assert.ok(note);
    assert.deepEqual(note.filingIds, ['S1102', 'S1190']);
    const loan = result.filings.find((f) => f.id === 'S1102');
    const repaid = result.filings.find((f) => f.id === 'S1190');
    assert.equal(loan.filed, '2020-01-20');
    assert.equal(repaid.filed, '2019-06-30');
  });

  it('records missing accounts for 2020-21 and missing annual returns', () => {
    assert.deepEqual(result.missingAccountYears, ['2020-21']);
    assert.deepEqual(result.missingAnnualReturnYears, [
      '2018-19',
      '2019-20',
      '2020-21',
      '2021-22',
      '2023-24',
      '2024-25',
    ]);
  });

  it('builds the expected verdict and key figures', () => {
    const verdict = buildVerdict(result);
    assert.equal(
      verdict,
      'Revenue grew from ₹96.4 lakh in 2017-18 to ₹11.25 Cr in 2024-25. Apart from its first part-year, the company made a loss once, in 2019-20. Accounts for 2020-21 are not in this data.'
    );

    const figures = buildKeyFigures(result);
    assert.equal(figures[0].value, '₹11.25 Cr');
    assert.equal(figures[0].helper, 'FY 2024-25');
    assert.equal(figures[1].value, '₹1.02 Cr');
    assert.equal(figures[1].helper, '9.1% of revenue');
    assert.equal(figures[2].value, '+26%');
    assert.equal(figures[2].helper, 'Compared with FY 2023-24');
  });
});

describe('format helpers', () => {
  it('formats Indian money units correctly', () => {
    assert.equal(formatMoney(112460000), '₹11.25 Cr');
    assert.equal(formatMoney(9640000), '₹96.4 lakh');
    assert.equal(formatMoney(45000), '₹45,000');
    assert.equal(formatMoney(-310000), '-₹3.1 lakh');
    assert.equal(formatMoney(0), '₹0');
  });

  it('validates dates and rejects impossible dates', () => {
    assert.equal(parseDate('2019-10-29'), '2019-10-29');
    assert.equal(parseDate('29/10/2019'), '2019-10-29');
    assert.equal(parseDate('2020-02-29'), '2020-02-29');
    assert.equal(parseDate('2021-02-29'), null);
    assert.equal(parseDate('31/04/2021'), null);
    assert.equal(parseDate('2021-13-01'), null);
    assert.equal(dateToFY('2020-03-31'), '2019-20');
    assert.equal(dateToFY('2020-04-01'), '2020-21');
  });
});

describe('input validation and edge cases (DESIGN.md section 5 & 6)', () => {
  it('handles empty, invalid JSON, missing filings, empty list, and size limits', () => {
    assert.equal(parseAndClean('   ').error, 'Paste some data or choose a file.');
    assert.equal(
      parseAndClean('{not json').error,
      "This isn't valid JSON. Check for a missing comma or bracket."
    );
    assert.equal(
      parseAndClean('{"company":"A"}').error,
      "We couldn't find a list called `filings`."
    );
    assert.equal(parseAndClean('{"filings":[]}').error, 'The file has no filings.');
    assert.equal(
      parseAndClean('a'.repeat(MAX_BYTES + 1)).error,
      'This file is too large. The limit is 2 MB or 5,000 filings.'
    );

    const tooMany = Array.from({ length: MAX_FILINGS + 1 }, (_, i) => ({
      id: `F${i}`,
      form: 'Other',
      filed: '2022-01-01',
    }));
    assert.equal(
      cleanDataset({ filings: tooMany }).error,
      'This file is too large. The limit is 2 MB or 5,000 filings.'
    );
  });

  it('handles conflicting duplicate IDs by keeping the latest filed and warning', () => {
    const res = cleanDataset({
      company: 'Test Co',
      filings: [
        { id: 'D1', form: 'Accounts', filed: '2021-09-01', financial_year: '2020-21', unit: 'lakhs', revenue: 10, profit: 1 },
        { id: 'D1', form: 'Accounts', filed: '2021-10-01', financial_year: '2020-21', unit: 'lakhs', revenue: 20, profit: 2 },
      ],
    });
    assert.equal(res.ok, true);
    assert.equal(res.result.activeAccounts[0].revenue_inr, 2000000);
    assert.ok(res.result.dataNotes.some((n) => n.type === 'id_conflict'));
  });

  it('leaves missing numbers blank (never zero) and flags unknown units', () => {
    const res = cleanDataset({
      filings: [
        { id: 'A1', form: 'Accounts', filed: '2022-10-01', financial_year: '2021-22', unit: 'lakhs', revenue: 50 },
        { id: 'A2', form: 'Accounts', filed: '2023-10-01', financial_year: '2022-23', unit: 'millions', revenue: 5, profit: 1 },
      ],
    });
    assert.equal(res.ok, true);
    assert.equal(res.result.accountsSeries[0].revenue_inr, 5000000);
    assert.equal(res.result.accountsSeries[0].profit_inr, null);
    assert.equal(res.result.accountsSeries[1].revenue_inr, null);
    assert.ok(res.result.dataNotes.some((n) => n.type === 'unknown_unit'));
  });

  it('skips bad records, uses Unnamed company, handles unknown forms and HTML text safely', () => {
    const res = cleanDataset({
      company: '<script>alert(1)</script> Corp',
      filings: [
        null,
        { id: 'BAD', form: 'Accounts', filed: '2021-02-30' },
        { id: 'OK1', form: '<b>Special</b>', filed: '2022-05-01' },
      ],
    });
    assert.equal(res.ok, true);
    assert.equal(res.result.company, '<script>alert(1)</script> Corp');
    assert.equal(res.result.skippedRecords.length, 2);
    assert.equal(describeFiling(res.result.filings[0]), 'Other filing: <b>Special</b>.');
    assert.equal(buildVerdict(res.result), "No accounts found, so revenue and profit can't be shown.");

    const unnamed = cleanDataset({
      filings: [{ id: 'X1', form: 'Annual return', filed: '2022-05-01', financial_year: '2021-22', shareholders: 3 }],
    });
    assert.equal(unnamed.result.company, 'Unnamed company');
  });

  it('warns without changing when only one neighbour exists and jump exceeds 20x', () => {
    const res = cleanDataset({
      filings: [
        { id: 'Y1', form: 'Accounts', filed: '2022-10-01', financial_year: '2021-22', unit: 'lakhs', revenue: 10, profit: 1 },
        { id: 'Y2', form: 'Accounts', filed: '2023-10-01', financial_year: '2022-23', unit: 'lakhs', revenue: 500, profit: 50 },
      ],
    });
    assert.equal(res.ok, true);
    assert.equal(res.result.accountsSeries[0].revenue_inr, 1000000);
    assert.equal(res.result.accountsSeries[1].revenue_inr, 50000000);
    assert.ok(res.result.dataNotes.some((n) => n.type === 'unit_suspect'));
  });

  it('handles a 50-year dataset cleanly', () => {
    const filings = Array.from({ length: 50 }, (_, i) => {
      const start = 1975 + i;
      const endTwo = String((start + 1) % 100).padStart(2, '0');
      return {
        id: `F${start}`,
        form: 'Accounts',
        filed: `${start + 1}-10-15`,
        financial_year: `${start}-${endTwo}`,
        unit: 'lakhs',
        revenue: 100 + i * 10,
        profit: i % 10 === 0 ? -5 : 10 + i,
      };
    });
    const res = cleanDataset({ company: 'Fifty Year Ltd', filings });
    assert.equal(res.ok, true);
    assert.equal(res.result.accountsSeries.length, 50);
    const verdict = buildVerdict(res.result);
    assert.match(verdict, /made a loss in 5 years\./);
  });
});

import {
  dateToFY,
  formatDate,
  formatFYFromStart,
  formatMoney,
  formatMoneyDelta,
  isAfterAprilFirst,
  joinList,
  parseDate,
  parseFY,
} from './format.js';

export const MAX_BYTES = 2 * 1024 * 1024;
export const MAX_FILINGS = 5000;

export const UNIT_FACTORS = {
  rupees: 1,
  lakhs: 100000,
  crores: 10000000,
};

const UNIT_ALIASES = {
  rupee: 'rupees',
  rupees: 'rupees',
  lakh: 'lakhs',
  lakhs: 'lakhs',
  crore: 'crores',
  crores: 'crores',
};

const UNIT_RATIO_TRIGGER = 20;
const UNIT_MATCH_THRESHOLD = 3;

function normalizeUnit(raw) {
  if (typeof raw !== 'string') return null;
  const key = raw.trim().toLowerCase();
  return UNIT_ALIASES[key] || null;
}

function asFiniteNumber(value) {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function asCleanString(value) {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

function asStringArray(value) {
  if (!Array.isArray(value)) return [];
  return value.map(asCleanString).filter(Boolean);
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function utf8ByteLength(text) {
  return new TextEncoder().encode(text).length;
}

function withinFactor(a, b, factor) {
  if (a <= 0 || b <= 0) return false;
  return Math.max(a / b, b / a) <= factor;
}

function canonicalKey(record) {
  return JSON.stringify({
    id: record.id,
    form: record.form,
    filed: record.filed,
    financial_year: record.financial_year,
    unit: record.unit,
    revenue_inr: record.revenue_inr,
    profit_inr: record.profit_inr,
    shareholders: record.shareholders,
    shares: record.shares,
    raised_inr: record.raised_inr,
    capital_inr: record.capital_inr,
    directors: record.directors,
    lender: record.lender,
    amount_inr: record.amount_inr,
    name: record.name,
    note: record.note,
  });
}

function formatUnitValue(rawValue, unit) {
  if (rawValue === null || !unit) return 'Not available';
  return formatMoney(Math.round(rawValue * UNIT_FACTORS[unit]));
}

function sortByFiledThenIndex(a, b) {
  if (a.filed !== b.filed) {
    return a.filed < b.filed ? -1 : 1;
  }
  return a._index - b._index;
}

function addNote(notes, note) {
  const id = `note-${notes.length + 1}`;
  notes.push({
    id,
    ...note,
  });
  return id;
}

/**
 * Parse raw JSON text and run all cleaning checks.
 * Returns { ok: true, result } or { ok: false, error }.
 */
export function parseAndClean(rawText, knownByteSize = null) {
  if (typeof rawText !== 'string' || rawText.trim().length === 0) {
    return { ok: false, error: 'Paste some data or choose a file.' };
  }

  const size = knownByteSize !== null ? knownByteSize : utf8ByteLength(rawText);
  if (size > MAX_BYTES) {
    return { ok: false, error: 'This file is too large. The limit is 2 MB or 5,000 filings.' };
  }

  let parsed;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return { ok: false, error: "This isn't valid JSON. Check for a missing comma or bracket." };
  }

  return cleanDataset(parsed);
}

/**
 * Clean a parsed filing dataset object. Pure function with no DOM access.
 * Pipeline: check -> normalise -> de-duplicate -> apply revisions -> check units -> gaps & conflicts.
 */
export function cleanDataset(data) {
  if (!isPlainObject(data) || !Array.isArray(data.filings)) {
    return { ok: false, error: 'We couldn\'t find a list called `filings`.' };
  }

  if (data.filings.length === 0) {
    return { ok: false, error: 'The file has no filings.' };
  }

  if (data.filings.length > MAX_FILINGS) {
    return { ok: false, error: 'This file is too large. The limit is 2 MB or 5,000 filings.' };
  }

  const company = asCleanString(data.company) || 'Unnamed company';
  const datasetNote = asCleanString(data.note);
  const dataNotes = [];
  const skippedRecords = [];
  const normalized = [];

  // 1. Check and normalise each filing
  for (let i = 0; i < data.filings.length; i++) {
    const raw = data.filings[i];
    if (!isPlainObject(raw)) {
      skippedRecords.push({ index: i + 1, reason: 'Record is not an object.' });
      addNote(dataNotes, {
        severity: 'warn',
        type: 'bad_record',
        title: 'Bad record skipped',
        found: `Record #${i + 1} is not a valid filing object.`,
        action: 'Skipped it and showed the rest of the filings.',
        filingIds: [],
        financialYear: null,
      });
      continue;
    }

    const id = asCleanString(raw.id);
    const form = asCleanString(raw.form);
    const filed = parseDate(raw.filed);

    if (!id || !form || !filed) {
      const missing = [];
      if (!id) missing.push('id');
      if (!form) missing.push('form');
      if (!filed) {
        missing.push(raw.filed ? `valid filed date (got "${String(raw.filed)}")` : 'filed date');
      }
      const label = id || `Record #${i + 1}`;
      skippedRecords.push({ index: i + 1, id, reason: `Missing or invalid ${missing.join(', ')}.` });
      addNote(dataNotes, {
        severity: 'warn',
        type: 'bad_record',
        title: 'Bad record skipped',
        found: `${label} is missing or has an invalid ${missing.join(', ')}.`,
        action: 'Skipped it and showed the rest of the filings.',
        filingIds: id ? [id] : [],
        financialYear: null,
      });
      continue;
    }

    const rawFY = raw.financial_year;
    let financialYear = null;
    if (rawFY !== null && rawFY !== undefined && String(rawFY).trim() !== '') {
      const parsedFY = parseFY(String(rawFY));
      if (parsedFY) {
        financialYear = parsedFY.label;
      } else {
        addNote(dataNotes, {
          severity: 'warn',
          type: 'bad_fy',
          title: 'Invalid financial year',
          found: `${id} has an unrecognised financial year ("${String(rawFY)}").`,
          action: form === 'Accounts'
            ? 'Left it out of the yearly financial charts.'
            : 'Placed it on the timeline using its filed date.',
          filingIds: [id],
          financialYear: null,
        });
      }
    }

    const formKey = form.toLowerCase();
    const record = {
      _index: i,
      id,
      form,
      formKey,
      filed,
      rawFiled: String(raw.filed).trim(),
      financial_year: financialYear,
      timelineFY: financialYear || dateToFY(filed),
      unit: null,
      rawUnit: null,
      rawRevenue: null,
      rawProfit: null,
      revenue_inr: null,
      profit_inr: null,
      shareholders: null,
      shares: null,
      raised_inr: null,
      capital_inr: null,
      directors: [],
      lender: null,
      amount_inr: null,
      name: null,
      note: asCleanString(raw.note),
      markers: [],
      noteIds: [],
      unitCorrection: null,
      unitSuspect: false,
      revisedFrom: null,
      loanDateConflict: false,
    };

    if (formKey === 'accounts') {
      record.rawUnit = raw.unit !== undefined && raw.unit !== null ? String(raw.unit).trim() : null;
      record.rawRevenue = asFiniteNumber(raw.revenue);
      record.rawProfit = asFiniteNumber(raw.profit);

      const unit = normalizeUnit(raw.unit);
      record.unit = unit;

      if (!unit) {
        const unitLabel = record.rawUnit ? `"${record.rawUnit}"` : 'missing';
        const noteId = addNote(dataNotes, {
          severity: 'warn',
          type: 'unknown_unit',
          title: 'Unknown money unit',
          found: `${id}${financialYear ? ` (FY ${financialYear})` : ''} has an unknown or missing unit (${unitLabel}).`,
          action: 'Left revenue and profit blank instead of guessing.',
          filingIds: [id],
          financialYear,
        });
        record.noteIds.push(noteId);
      } else {
        const factor = UNIT_FACTORS[unit];
        record.revenue_inr = record.rawRevenue !== null ? Math.round(record.rawRevenue * factor) : null;
        record.profit_inr = record.rawProfit !== null ? Math.round(record.rawProfit * factor) : null;
      }

      if (!financialYear) {
        const fallbackNote = addNote(dataNotes, {
          severity: 'warn',
          type: 'missing_fy',
          title: 'Accounts missing financial year',
          found: `${id} is an Accounts filing without a valid financial year.`,
          action: 'Left it out of the yearly charts.',
          filingIds: [id],
          financialYear: null,
        });
        record.noteIds.push(fallbackNote);
      }

      record.timelineFY = financialYear || dateToFY(filed);
    } else {
      // Non-accounts events are placed by filed date (Section 4.4)
      record.timelineFY = dateToFY(filed);

      if (formKey === 'incorporation') {
        record.directors = asStringArray(raw.directors);
        record.capital_inr = asFiniteNumber(raw.capital_inr);
      } else if (formKey === 'annual return') {
        record.shareholders = asFiniteNumber(raw.shareholders);
      } else if (formKey === 'share allotment') {
        record.shares = asFiniteNumber(raw.shares);
        record.raised_inr = asFiniteNumber(raw.raised_inr);
      } else if (formKey === 'loan registered' || formKey === 'loan repaid') {
        record.lender = asCleanString(raw.lender);
        record.amount_inr = asFiniteNumber(raw.amount_inr);
      } else if (formKey === 'director joined' || formKey === 'director left') {
        record.name = asCleanString(raw.name);
      }
    }

    normalized.push(record);
  }

  // 2. De-duplicate by filing ID
  const byId = new Map();
  for (const record of normalized) {
    if (!byId.has(record.id)) {
      byId.set(record.id, []);
    }
    byId.get(record.id).push(record);
  }

  const deduped = [];
  for (const [id, group] of byId.entries()) {
    if (group.length === 1) {
      deduped.push(group[0]);
      continue;
    }

    const uniqueByContent = new Map();
    for (const item of group) {
      const key = canonicalKey(item);
      if (!uniqueByContent.has(key)) {
        uniqueByContent.set(key, item);
      }
    }

    const distinct = Array.from(uniqueByContent.values());
    if (distinct.length === 1) {
      // Prefer the copy whose raw date was already ISO YYYY-MM-DD if available
      const kept = group.find((g) => g.rawFiled === g.filed) || group[0];
      const dupCount = group.length;
      const dateFormats = Array.from(new Set(group.map((g) => g.rawFiled)));
      const formatHint = dateFormats.length > 1
        ? ` (filed dates matched after normalising ${dateFormats.join(' and ')} to ${kept.filed})`
        : '';
      const noteId = addNote(dataNotes, {
        severity: 'info',
        type: 'duplicate',
        title: 'Duplicate filing merged',
        found: `${id} appeared ${dupCount} times with identical details${formatHint}.`,
        action: 'Kept one copy so it is not counted twice.',
        filingIds: [id],
        financialYear: kept.financial_year,
      });
      kept.markers.push('duplicate');
      kept.noteIds.push(noteId);
      deduped.push(kept);
    } else {
      const sorted = [...distinct].sort(sortByFiledThenIndex);
      const kept = sorted[sorted.length - 1];
      const noteId = addNote(dataNotes, {
        severity: 'warn',
        type: 'id_conflict',
        title: 'Conflicting duplicate ID',
        found: `${id} appeared ${group.length} times with different details.`,
        action: `Used the latest filed version (${formatDate(kept.filed)}). Please verify the original filings.`,
        filingIds: [id],
        financialYear: kept.financial_year,
      });
      kept.markers.push('conflict');
      kept.noteIds.push(noteId);
      deduped.push(kept);
    }
  }

  // 3. Apply revisions for Accounts filings sharing a financial_year
  const accountsByFY = new Map();
  const nonAccounts = [];
  const orphanAccounts = [];

  for (const record of deduped) {
    if (record.formKey === 'accounts') {
      if (record.financial_year) {
        if (!accountsByFY.has(record.financial_year)) {
          accountsByFY.set(record.financial_year, []);
        }
        accountsByFY.get(record.financial_year).push(record);
      } else {
        orphanAccounts.push(record);
      }
    } else {
      nonAccounts.push(record);
    }
  }

  const activeAccounts = [];
  const supersededAccounts = [];

  for (const [fy, group] of accountsByFY.entries()) {
    if (group.length === 1) {
      activeAccounts.push(group[0]);
      continue;
    }

    const sorted = [...group].sort(sortByFiledThenIndex);
    const latest = sorted[sorted.length - 1];
    const previous = sorted[sorted.length - 2];

    const revDelta =
      latest.revenue_inr !== null && previous.revenue_inr !== null
        ? latest.revenue_inr - previous.revenue_inr
        : null;
    const profDelta =
      latest.profit_inr !== null && previous.profit_inr !== null
        ? latest.profit_inr - previous.profit_inr
        : null;

    const deltaParts = [];
    if (revDelta !== null) deltaParts.push(`revenue ${formatMoneyDelta(revDelta)}`);
    if (profDelta !== null) deltaParts.push(`profit ${formatMoneyDelta(profDelta)}`);

    const oldSummary = `revenue ${formatMoney(previous.revenue_inr)}, profit ${formatMoney(previous.profit_inr)}`;
    const newSummary = `revenue ${formatMoney(latest.revenue_inr)}, profit ${formatMoney(latest.profit_inr)}`;

    const noteId = addNote(dataNotes, {
      severity: 'info',
      type: 'revision',
      title: 'Revised accounts used',
      found: `FY ${fy} has ${group.length} accounts filings (${group.map((g) => g.id).join(', ')}). Previous ${previous.id}: ${oldSummary}.`,
      action: `Used latest filed ${latest.id} (${formatDate(latest.filed)}): ${newSummary}${deltaParts.length ? ` (${deltaParts.join(', ')})` : ''}.`,
      filingIds: sorted.map((g) => g.id),
      financialYear: fy,
    });

    latest.revisedFrom = {
      id: previous.id,
      filed: previous.filed,
      revenue_inr: previous.revenue_inr,
      profit_inr: previous.profit_inr,
      revenueDelta: revDelta,
      profitDelta: profDelta,
      allPreviousIds: sorted.slice(0, -1).map((g) => g.id),
    };
    latest.markers.push('revised');
    latest.noteIds.push(noteId);

    for (let i = 0; i < sorted.length - 1; i++) {
      supersededAccounts.push(sorted[i]);
    }
    activeAccounts.push(latest);
  }

  // Sort active accounts chronologically by financial year
  activeAccounts.sort((a, b) => {
    const ya = parseFY(a.financial_year).startYear;
    const yb = parseFY(b.financial_year).startYear;
    return ya - yb;
  });

  // 4. Unit check (Section 6.4)
  // Pass 1: years with both an earlier and later positive-revenue neighbour
  const revCandidates = activeAccounts.filter(
    (rec) => rec.unit && rec.rawRevenue !== null && rec.revenue_inr !== null && rec.revenue_inr > 0
  );
  const originalRevenues = revCandidates.map((rec) => rec.revenue_inr);
  const unitNames = Object.keys(UNIT_FACTORS);

  const twoNeighbourCorrections = [];
  for (let i = 1; i < revCandidates.length - 1; i++) {
    const rec = revCandidates[i];
    const rev = originalRevenues[i];
    const prevRev = originalRevenues[i - 1];
    const nextRev = originalRevenues[i + 1];

    const tooSmall = prevRev / rev > UNIT_RATIO_TRIGGER && nextRev / rev > UNIT_RATIO_TRIGGER;
    const tooLarge = rev / prevRev > UNIT_RATIO_TRIGGER && rev / nextRev > UNIT_RATIO_TRIGGER;

    if (!tooSmall && !tooLarge) continue;

    const matches = unitNames.filter((candidateUnit) => {
      if (candidateUnit === rec.unit) return false;
      const candRev = rec.rawRevenue * UNIT_FACTORS[candidateUnit];
      return (
        withinFactor(candRev, prevRev, UNIT_MATCH_THRESHOLD) &&
        withinFactor(candRev, nextRev, UNIT_MATCH_THRESHOLD)
      );
    });

    if (matches.length === 1) {
      twoNeighbourCorrections.push({ rec, toUnit: matches[0] });
    } else {
      const noteId = addNote(dataNotes, {
        severity: 'warn',
        type: 'unit_suspect',
        title: 'Unusual jump in figures',
        found: `${rec.id} (FY ${rec.financial_year}) shows revenue ${formatMoney(rev)} (${rec.rawRevenue} ${rec.unit}), which is over 20× away from both neighbouring years.`,
        action: 'No single unit change brought it within 3× of both neighbours, so we kept the original value. Please verify.',
        filingIds: [rec.id],
        financialYear: rec.financial_year,
      });
      rec.unitSuspect = true;
      rec.markers.push('unit-warning');
      rec.noteIds.push(noteId);
    }
  }

  // Apply Pass 1 corrections together so neighbour checks are order-independent
  for (const { rec, toUnit } of twoNeighbourCorrections) {
    const fromUnit = rec.unit;
    const factor = UNIT_FACTORS[toUnit];
    const originalRevenueInr = rec.revenue_inr;
    const originalProfitInr = rec.profit_inr;
    const correctedRevenueInr = Math.round(rec.rawRevenue * factor);
    const correctedProfitInr = rec.rawProfit !== null ? Math.round(rec.rawProfit * factor) : null;

    rec.unit = toUnit;
    rec.revenue_inr = correctedRevenueInr;
    rec.profit_inr = correctedProfitInr;
    rec.unitCorrection = {
      fromUnit,
      toUnit,
      originalRevenue: rec.rawRevenue,
      originalProfit: rec.rawProfit,
      originalRevenueInr,
      originalProfitInr,
      correctedRevenueInr,
      correctedProfitInr,
    };

    const profitDetail = originalProfitInr !== null && correctedProfitInr !== null
      ? `; profit adjusted from ${formatMoney(originalProfitInr)} to ${formatMoney(correctedProfitInr)}`
      : '';

    const noteId = addNote(dataNotes, {
      severity: 'warn',
      type: 'unit_corrected',
      title: 'Likely unit mistake corrected',
      found: `${rec.id} (FY ${rec.financial_year}) listed revenue as ${rec.rawRevenue} ${fromUnit} (${formatMoney(originalRevenueInr)}), over 20× smaller or larger than both neighbouring years.`,
      action: `Corrected unit from ${fromUnit} to ${toUnit}: revenue shown as ${formatMoney(correctedRevenueInr)}${profitDetail}. Original value was ${formatUnitValue(rec.rawRevenue, fromUnit)}.`,
      filingIds: [rec.id],
      financialYear: rec.financial_year,
    });
    rec.markers.push('unit-corrected');
    rec.noteIds.push(noteId);
  }

  // Pass 2: single-neighbour edge years (checked after Pass 1 corrections)
  if (revCandidates.length >= 2) {
    const edgeChecks = [
      { rec: revCandidates[0], nbr: revCandidates[1] },
      { rec: revCandidates[revCandidates.length - 1], nbr: revCandidates[revCandidates.length - 2] },
    ];
    for (const { rec, nbr } of edgeChecks) {
      if (rec.unitCorrection || rec.unitSuspect) continue;
      const rev = rec.revenue_inr;
      const nbrRev = nbr.revenue_inr;
      if (rev <= 0 || nbrRev <= 0) continue;
      if (nbrRev / rev > UNIT_RATIO_TRIGGER || rev / nbrRev > UNIT_RATIO_TRIGGER) {
        const noteId = addNote(dataNotes, {
          severity: 'warn',
          type: 'unit_suspect',
          title: 'Unusual jump in figures',
          found: `${rec.id} (FY ${rec.financial_year}) shows revenue ${formatMoney(rev)} (${rec.rawRevenue} ${rec.unit}), over 20× away from FY ${nbr.financial_year}.`,
          action: 'Only one neighbouring year exists, so we flagged it without changing the value.',
          filingIds: [rec.id],
          financialYear: rec.financial_year,
        });
        rec.unitSuspect = true;
        rec.markers.push('unit-warning');
        rec.noteIds.push(noteId);
      }
    }
  }

  // 5. Loan date check (Section 6.5)
  const loansByKey = new Map();
  const repayments = [];
  for (const record of nonAccounts) {
    if ((record.formKey === 'loan registered' || record.formKey === 'loan repaid') && record.lender && record.amount_inr !== null) {
      const key = `${record.lender.toLowerCase()}::${record.amount_inr}`;
      if (record.formKey === 'loan registered') {
        if (!loansByKey.has(key)) loansByKey.set(key, []);
        loansByKey.get(key).push(record);
      } else {
        repayments.push({ key, record });
      }
    }
  }

  for (const { key, record: repaid } of repayments) {
    const matches = loansByKey.get(key);
    if (!matches || matches.length === 0) continue;

    // Flag if repayment is dated before any matching registration when no earlier registration matches
    const sortedMatches = [...matches].sort(sortByFiledThenIndex);
    const earliest = sortedMatches[0];
    if (repaid.filed < earliest.filed) {
      repaid.loanDateConflict = true;
      earliest.loanDateConflict = true;
      repaid.markers.push('loan-conflict');
      earliest.markers.push('loan-conflict');
      const noteId = addNote(dataNotes, {
        severity: 'warn',
        type: 'loan_date_conflict',
        title: 'Loan repayment dated before registration',
        found: `Repayment ${repaid.id} (${formatDate(repaid.filed)}) for ${formatMoney(repaid.amount_inr)} from ${repaid.lender} is dated before registration ${earliest.id} (${formatDate(earliest.filed)}).`,
        action: 'Flagged both filings and kept their original dates unchanged.',
        filingIds: [earliest.id, repaid.id],
        financialYear: null,
      });
      repaid.noteIds.push(noteId);
      earliest.noteIds.push(noteId);
    }
  }

  // 6. Build continuous accounts timeline (first to last FY, including gaps)
  const accountsSeries = [];
  const missingAccountYears = [];
  const activeAccountsByFY = new Map(activeAccounts.map((a) => [a.financial_year, a]));

  if (activeAccounts.length > 0) {
    const firstYear = parseFY(activeAccounts[0].financial_year).startYear;
    const lastYear = parseFY(activeAccounts[activeAccounts.length - 1].financial_year).startYear;

    for (let y = firstYear; y <= lastYear; y++) {
      const fy = formatFYFromStart(y);
      const rec = activeAccountsByFY.get(fy) || null;
      if (!rec) {
        missingAccountYears.push(fy);
        addNote(dataNotes, {
          severity: 'warn',
          type: 'missing_accounts',
          title: 'Missing accounts year',
          found: `No accounts filing found for FY ${fy}.`,
          action: 'Left this year blank on the charts instead of estimating a figure.',
          filingIds: [],
          financialYear: fy,
        });
      }
      accountsSeries.push({
        financial_year: fy,
        startYear: y,
        hasAccounts: Boolean(rec),
        revenue_inr: rec ? rec.revenue_inr : null,
        profit_inr: rec ? rec.profit_inr : null,
        record: rec,
      });
    }
  }

  // 7. Missing annual returns between first and last accounts FY
  const annualReturnYears = new Set(
    nonAccounts
      .filter((r) => r.formKey === 'annual return' && r.financial_year)
      .map((r) => r.financial_year)
  );
  // Also credit annual return by filed year if financial_year wasn't supplied? No, follow explicit financial_year when present.
  const missingAnnualReturnYears = [];
  if (accountsSeries.length > 0) {
    for (const slot of accountsSeries) {
      if (!annualReturnYears.has(slot.financial_year)) {
        missingAnnualReturnYears.push(slot.financial_year);
      }
    }
    if (missingAnnualReturnYears.length > 0) {
      addNote(dataNotes, {
        severity: 'info',
        type: 'missing_annual_returns',
        title: 'Missing annual returns',
        found: `No annual return filing found for FY ${joinList(missingAnnualReturnYears)}.`,
        action: 'Noted the gap here; shareholder counts are only shown for years with filings.',
        filingIds: [],
        financialYear: null,
      });
    }
  }

  // 8. Incorporation info for part-year detection
  const incorporationRecords = nonAccounts
    .filter((r) => r.formKey === 'incorporation')
    .sort(sortByFiledThenIndex);
  const incorporation = incorporationRecords[0] || null;
  const incorporationFY = incorporation ? dateToFY(incorporation.filed) : null;
  const partYearFY = incorporation && isAfterAprilFirst(incorporation.filed) ? incorporationFY : null;

  // 9. Group timeline events by FY (newest year first)
  const timelineMap = new Map();
  const addToTimeline = (fy, item) => {
    const key = fy || 'Undated';
    if (!timelineMap.has(key)) {
      timelineMap.set(key, []);
    }
    timelineMap.get(key).push(item);
  };

  for (const rec of activeAccounts) {
    addToTimeline(rec.financial_year, rec);
  }
  for (const rec of orphanAccounts) {
    addToTimeline(rec.timelineFY, rec);
  }
  for (const rec of nonAccounts) {
    addToTimeline(rec.timelineFY, rec);
  }

  const timelineYears = Array.from(timelineMap.entries())
    .map(([fy, events]) => {
      const parsed = parseFY(fy);
      const sortedEvents = [...events].sort((a, b) => {
        // Put Accounts first within a year, then chronologically by filed date
        if (a.formKey === 'accounts' && b.formKey !== 'accounts') return -1;
        if (b.formKey === 'accounts' && a.formKey !== 'accounts') return 1;
        return sortByFiledThenIndex(a, b);
      });
      return {
        financial_year: fy,
        startYear: parsed ? parsed.startYear : -1,
        isPartYear: fy === partYearFY,
        events: sortedEvents,
        isMissingAccounts: accountsSeries.length > 0 && missingAccountYears.includes(fy),
      };
    });

  // Also ensure missing-account years appear in the timeline as explicit blank notices
  for (const missingFY of missingAccountYears) {
    if (!timelineMap.has(missingFY)) {
      const parsed = parseFY(missingFY);
      timelineYears.push({
        financial_year: missingFY,
        startYear: parsed ? parsed.startYear : -1,
        isPartYear: missingFY === partYearFY,
        events: [],
        isMissingAccounts: true,
      });
    }
  }

  // Sort ascending (oldest financial year first), keeping 'Undated' at the end
  timelineYears.sort((a, b) => {
    if (a.startYear === -1 && b.startYear !== -1) return 1;
    if (b.startYear === -1 && a.startYear !== -1) return -1;
    return a.startYear - b.startYear;
  });

  return {
    ok: true,
    result: {
      company,
      datasetNote,
      totalInputFilings: data.filings.length,
      keptFilingsCount: deduped.length,
      skippedRecords,
      incorporation,
      partYearFY,
      accountsSeries,
      activeAccounts,
      supersededAccounts,
      missingAccountYears,
      missingAnnualReturnYears,
      timelineYears,
      dataNotes,
      filings: [...activeAccounts, ...orphanAccounts, ...nonAccounts],
    },
  };
}

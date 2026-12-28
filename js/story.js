import {
  formatCount,
  formatDate,
  formatMoney,
  formatPercent,
  formatPrice,
  formatSignedPercent,
  joinList,
} from './format.js';

/**
 * Build the rule-based 2-3 sentence verdict from cleaned data.
 */
export function buildVerdict(cleaned) {
  const { accountsSeries, partYearFY, missingAccountYears } = cleaned;
  const withRevenue = accountsSeries.filter(
    (item) => item.hasAccounts && item.revenue_inr !== null
  );

  if (withRevenue.length === 0) {
    return "No accounts found, so revenue and profit can't be shown.";
  }

  const sentences = [];

  if (withRevenue.length === 1) {
    const only = withRevenue[0];
    const profitText =
      only.profit_inr === null
        ? 'profit was not reported'
        : only.profit_inr < 0
          ? `it made a loss of ${formatMoney(Math.abs(only.profit_inr))}`
          : `profit was ${formatMoney(only.profit_inr)}`;
    sentences.push(
      `In FY ${only.financial_year}, revenue was ${formatMoney(only.revenue_inr)} and ${profitText}.`
    );
  } else {
    const fullYears = partYearFY
      ? withRevenue.filter((item) => item.financial_year !== partYearFY)
      : withRevenue;

    if (fullYears.length === 1) {
      const only = fullYears[0];
      const profitText =
        only.profit_inr === null
          ? 'profit was not reported'
          : only.profit_inr < 0
            ? `it made a loss of ${formatMoney(Math.abs(only.profit_inr))}`
            : `profit was ${formatMoney(only.profit_inr)}`;
      sentences.push(
        `In FY ${only.financial_year} (its first full year), revenue was ${formatMoney(only.revenue_inr)} and ${profitText}.`
      );
    } else {
      const trendBase = fullYears.length >= 2 ? fullYears : withRevenue;
      const start = trendBase[0];
      const end = trendBase[trendBase.length - 1];
      let direction;
      if (start.revenue_inr === 0) {
        direction = end.revenue_inr > 0 ? 'grew' : end.revenue_inr < 0 ? 'fell' : 'stayed about the same';
      } else {
        const changeRatio = (end.revenue_inr - start.revenue_inr) / Math.abs(start.revenue_inr);
        if (Math.abs(changeRatio) <= 0.05) {
          direction = 'stayed about the same';
        } else if (changeRatio > 0) {
          direction = 'grew';
        } else {
          direction = 'fell';
        }
      }

      if (direction === 'stayed about the same') {
        sentences.push(
          `Revenue stayed about the same, from ${formatMoney(start.revenue_inr)} in ${start.financial_year} to ${formatMoney(end.revenue_inr)} in ${end.financial_year}.`
        );
      } else {
        sentences.push(
          `Revenue ${direction} from ${formatMoney(start.revenue_inr)} in ${start.financial_year} to ${formatMoney(end.revenue_inr)} in ${end.financial_year}.`
        );
      }
    }

    // Loss years summary (excluding the first part-year if present)
    const partYearEntry = partYearFY
      ? accountsSeries.find((item) => item.financial_year === partYearFY && item.hasAccounts)
      : null;
    const partYearHadLoss = Boolean(partYearEntry && partYearEntry.profit_inr !== null && partYearEntry.profit_inr < 0);

    const otherWithProfit = accountsSeries.filter(
      (item) =>
        item.hasAccounts &&
        item.profit_inr !== null &&
        item.financial_year !== partYearFY
    );
    const lossYears = otherWithProfit
      .filter((item) => item.profit_inr < 0)
      .map((item) => item.financial_year);

    if (otherWithProfit.length > 0) {
      const prefix = partYearHadLoss
        ? 'Apart from its first part-year, the company'
        : 'The company';

      if (lossYears.length === 0) {
        sentences.push(
          partYearHadLoss
            ? `${prefix} made a profit in every other year with accounts.`
            : `${prefix} made a profit in every year with accounts.`
        );
      } else if (lossYears.length === 1) {
        sentences.push(`${prefix} made a loss once, in ${lossYears[0]}.`);
      } else if (lossYears.length <= 3) {
        sentences.push(`${prefix} made a loss in ${joinList(lossYears)}.`);
      } else {
        sentences.push(`${prefix} made a loss in ${lossYears.length} years.`);
      }
    }
  }

  if (missingAccountYears.length > 0) {
    sentences.push(`Accounts for ${joinList(missingAccountYears)} are not in this data.`);
  }

  return sentences.join(' ');
}

/**
 * Build the 3 headline key figure cards.
 */
export function buildKeyFigures(cleaned) {
  const { accountsSeries } = cleaned;
  const latestSlot = [...accountsSeries].reverse().find((item) => item.hasAccounts) || null;

  if (!latestSlot) {
    return [
      {
        id: 'revenue',
        label: 'Latest revenue',
        subLabel: 'Total sales reported',
        value: 'Not available',
        helper: 'No accounts found',
        tone: 'neutral',
        noteId: null,
      },
      {
        id: 'profit',
        label: 'Latest profit',
        subLabel: 'Money made after costs',
        value: 'Not available',
        helper: 'No accounts found',
        tone: 'neutral',
        noteId: null,
      },
      {
        id: 'change',
        label: 'Revenue change',
        subLabel: 'Change from the year before',
        value: 'Not available',
        helper: 'No accounts found',
        tone: 'neutral',
        noteId: null,
      },
    ];
  }

  const latestIdx = accountsSeries.findIndex((item) => item.financial_year === latestSlot.financial_year);
  const prevSlot = latestIdx > 0 ? accountsSeries[latestIdx - 1] : null;
  const primaryNoteId =
    latestSlot.record && latestSlot.record.noteIds.length > 0
      ? latestSlot.record.noteIds[0]
      : null;

  // Revenue card
  const revenueValue =
    latestSlot.revenue_inr !== null ? formatMoney(latestSlot.revenue_inr) : 'Not available';
  const revenueCard = {
    id: 'revenue',
    label: 'Latest revenue',
    subLabel: 'Total sales reported',
    value: revenueValue,
    helper: `FY ${latestSlot.financial_year}`,
    tone: 'neutral',
    noteId: primaryNoteId,
  };

  // Profit card
  let profitValue = 'Not available';
  let profitHelper = `FY ${latestSlot.financial_year}`;
  let profitTone = 'neutral';

  if (latestSlot.profit_inr !== null) {
    const isLoss = latestSlot.profit_inr < 0;
    profitValue = formatMoney(latestSlot.profit_inr);
    profitTone = isLoss ? 'loss' : 'profit';
    if (latestSlot.revenue_inr !== null && latestSlot.revenue_inr > 0) {
      const margin = formatPercent(Math.abs(latestSlot.profit_inr) / latestSlot.revenue_inr);
      profitHelper = isLoss ? `Loss · ${margin} of revenue` : `${margin} of revenue`;
    } else if (isLoss) {
      profitHelper = 'Loss';
    }
  }

  const profitCard = {
    id: 'profit',
    label: 'Latest profit',
    subLabel: 'Money made after costs',
    value: profitValue,
    helper: profitHelper,
    tone: profitTone,
    noteId: primaryNoteId,
  };

  // Revenue change card (strictly compared with the immediately previous FY)
  let changeValue = 'Not available';
  let changeHelper = prevSlot
    ? `FY ${prevSlot.financial_year} has no usable revenue`
    : 'No earlier year in this data';
  let changeTone = 'neutral';

  if (
    prevSlot &&
    prevSlot.hasAccounts &&
    prevSlot.revenue_inr !== null &&
    prevSlot.revenue_inr > 0 &&
    latestSlot.revenue_inr !== null
  ) {
    const delta = (latestSlot.revenue_inr - prevSlot.revenue_inr) / prevSlot.revenue_inr;
    changeValue = formatSignedPercent(delta);
    changeHelper = `Compared with FY ${prevSlot.financial_year}`;
    changeTone = delta > 0 ? 'profit' : delta < 0 ? 'loss' : 'neutral';
  }

  const changeCard = {
    id: 'change',
    label: 'Revenue change',
    subLabel: 'Year-on-year sales change',
    value: changeValue,
    helper: changeHelper,
    tone: changeTone,
    noteId: null,
  };

  return [revenueCard, profitCard, changeCard];
}

/**
 * Convert a single cleaned filing into its plain-English timeline sentence.
 */
export function describeFiling(filing) {
  switch (filing.formKey) {
    case 'incorporation': {
      const directors =
        filing.directors && filing.directors.length > 0
          ? joinList(filing.directors)
          : 'unnamed directors';
      const capital =
        filing.capital_inr !== null ? formatMoney(filing.capital_inr) : 'an unspecified amount';
      return `Company set up with ${directors} and capital of ${capital}.`;
    }

    case 'accounts': {
      const rev =
        filing.revenue_inr !== null ? formatMoney(filing.revenue_inr) : 'not available';
      let profitText;
      if (filing.profit_inr === null) {
        profitText = 'profit not available';
      } else if (filing.profit_inr < 0) {
        profitText = `profit ${formatMoney(filing.profit_inr)} (Loss)`;
      } else {
        profitText = `profit ${formatMoney(filing.profit_inr)}`;
      }
      return `Revenue ${rev}, ${profitText}.`;
    }

    case 'annual return': {
      if (filing.shareholders === null) {
        return 'Annual return filed (shareholder count not listed).';
      }
      const n = formatCount(filing.shareholders);
      return `${n} ${filing.shareholders === 1 ? 'shareholder' : 'shareholders'}.`;
    }

    case 'share allotment': {
      const amount =
        filing.raised_inr !== null ? formatMoney(filing.raised_inr) : 'an unspecified amount';
      const shares =
        filing.shares !== null ? formatCount(filing.shares) : 'an unspecified number of';
      if (filing.raised_inr !== null && filing.shares !== null && filing.shares > 0) {
        const price = formatPrice(filing.raised_inr / filing.shares);
        return `Raised ${amount} by issuing ${shares} shares (${price} each).`;
      }
      return `Raised ${amount} by issuing ${shares} shares.`;
    }

    case 'loan registered': {
      const amount =
        filing.amount_inr !== null ? formatMoney(filing.amount_inr) : 'an unspecified amount';
      const lender = filing.lender || 'an unnamed lender';
      return `Loan of ${amount} from ${lender} registered.`;
    }

    case 'loan repaid': {
      const amount =
        filing.amount_inr !== null ? formatMoney(filing.amount_inr) : 'an unspecified amount';
      const lender = filing.lender || 'an unnamed lender';
      return `Loan of ${amount} from ${lender} recorded as repaid.`;
    }

    case 'director joined': {
      const name = filing.name || 'A director';
      return `${name} joined the board.`;
    }

    case 'director left': {
      const name = filing.name || 'A director';
      return `${name} left the board.`;
    }

    default:
      return `Other filing: ${filing.form}.`;
  }
}

/**
 * Small human-readable detail line for corrected/revised/conflicted filings on the timeline.
 */
export function buildFilingTags(filing) {
  const tags = [];
  if (filing.unitCorrection) {
    tags.push({
      label: `Unit corrected (was ${filing.unitCorrection.originalRevenue} ${filing.unitCorrection.fromUnit})`,
      tone: 'warn',
      noteId: filing.noteIds[filing.noteIds.length - 1] || null,
    });
  } else if (filing.unitSuspect) {
    tags.push({
      label: 'Check unit',
      tone: 'warn',
      noteId: filing.noteIds[0] || null,
    });
  }
  if (filing.revisedFrom) {
    tags.push({
      label: `Revised (replaces ${filing.revisedFrom.id})`,
      tone: 'brand',
      noteId: filing.noteIds[0] || null,
    });
  }
  if (filing.markers.includes('duplicate')) {
    tags.push({
      label: 'Duplicate merged',
      tone: 'muted',
      noteId: filing.noteIds[0] || null,
    });
  }
  if (filing.markers.includes('conflict')) {
    tags.push({
      label: 'Conflicting copy',
      tone: 'warn',
      noteId: filing.noteIds[0] || null,
    });
  }
  if (filing.loanDateConflict) {
    tags.push({
      label: 'Check loan dates',
      tone: 'warn',
      noteId: filing.noteIds[0] || null,
    });
  }
  if (filing.rawFiled && filing.rawFiled !== filing.filed && filing.formKey !== 'accounts') {
    tags.push({
      label: `Date normalised from ${filing.rawFiled}`,
      tone: 'muted',
      noteId: null,
    });
  }
  return tags;
}

export function buildFilingMeta(filing) {
  return `${filing.id} · Filed ${formatDate(filing.filed)}`;
}

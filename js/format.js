const enIN = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 });
const MONTH_NAMES = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
];

function trimDecimals(value, decimals) {
  return value.toFixed(decimals).replace(/\.?0+$/, '');
}

/**
 * Format a rupee amount using Indian scale rules:
 * - >= 1 crore: ₹11.25 Cr
 * - >= 1 lakh:  ₹96.4 lakh
 * - below:      ₹45,000 (en-IN)
 */
export function formatMoney(value) {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return 'Not available';
  }
  if (Object.is(value, -0) || value === 0) {
    return '₹0';
  }
  const sign = value < 0 ? '-' : '';
  const abs = Math.abs(value);

  if (abs >= 1e7 || Math.round(abs / 1e4) >= 1000) {
    return `${sign}₹${trimDecimals(abs / 1e7, 2)} Cr`;
  }
  if (abs >= 1e5 || Math.round(abs) >= 1e5) {
    return `${sign}₹${trimDecimals(abs / 1e5, 1)} lakh`;
  }
  return `${sign}₹${enIN.format(Math.round(abs))}`;
}

/**
 * Shorter money label suited for bar chart value labels.
 */
export function formatMoneyShort(value) {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return '';
  }
  if (Object.is(value, -0) || value === 0) {
    return '₹0';
  }
  const sign = value < 0 ? '-' : '';
  const abs = Math.abs(value);

  if (abs >= 1e7 || Math.round(abs / 1e4) >= 1000) {
    return `${sign}${trimDecimals(abs / 1e7, 2)} Cr`;
  }
  if (abs >= 1e5 || Math.round(abs) >= 1e5) {
    return `${sign}${trimDecimals(abs / 1e5, 1)} L`;
  }
  return `${sign}${enIN.format(Math.round(abs))}`;
}

export function formatMoneyDelta(value) {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return 'Not available';
  }
  if (value === 0) {
    return '₹0';
  }
  return value > 0 ? `+${formatMoney(value)}` : formatMoney(value);
}

export function formatMoneyInCrores(value) {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return 'No data';
  }
  return `${(value / 1e7).toFixed(3)} Cr`;
}

export function formatPercent(ratio) {
  if (typeof ratio !== 'number' || !Number.isFinite(ratio)) {
    return 'Not available';
  }
  const pct = ratio * 100;
  return `${trimDecimals(pct, 1)}%`;
}

export function formatSignedPercent(ratio) {
  if (typeof ratio !== 'number' || !Number.isFinite(ratio)) {
    return 'Not available';
  }
  const pct = Math.round(ratio * 100);
  if (pct === 0) return '0%';
  return `${pct > 0 ? '+' : ''}${pct}%`;
}

export function formatCount(value) {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return 'Not available';
  }
  return enIN.format(Math.round(value));
}

export function formatPrice(value) {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return 'Not available';
  }
  const rounded = Math.round(value * 100) / 100;
  if (Math.abs(rounded - Math.round(rounded)) < 0.005) {
    return `₹${enIN.format(Math.round(rounded))}`;
  }
  return `₹${rounded.toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function isValidCalendarDate(year, month, day) {
  if (year < 1800 || year > 2200) return false;
  if (month < 1 || month > 12) return false;
  if (day < 1 || day > 31) return false;
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

/**
 * Parse YYYY-MM-DD or DD/MM/YYYY and reject impossible dates.
 * Returns normalized YYYY-MM-DD or null.
 */
export function parseDate(raw) {
  if (typeof raw !== 'string') return null;
  const value = raw.trim();
  let year;
  let month;
  let day;

  let match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (match) {
    year = Number(match[1]);
    month = Number(match[2]);
    day = Number(match[3]);
  } else {
    match = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(value);
    if (!match) return null;
    day = Number(match[1]);
    month = Number(match[2]);
    year = Number(match[3]);
  }

  if (!isValidCalendarDate(year, month, day)) {
    return null;
  }

  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/**
 * Format a normalized YYYY-MM-DD date as e.g. "29 Oct 2019".
 */
export function formatDate(isoDate) {
  const parsed = parseDate(isoDate);
  if (!parsed) return typeof isoDate === 'string' && isoDate.trim() ? isoDate.trim() : 'Unknown date';
  const [year, month, day] = parsed.split('-').map(Number);
  return `${day} ${MONTH_NAMES[month - 1]} ${year}`;
}

/**
 * Return the Indian financial year (April to March) for a YYYY-MM-DD date.
 */
export function dateToFY(isoDate) {
  const parsed = parseDate(isoDate);
  if (!parsed) return null;
  const [year, month] = parsed.split('-').map(Number);
  const startYear = month >= 4 ? year : year - 1;
  return formatFYFromStart(startYear);
}

/**
 * Check if a YYYY-MM-DD date falls after 1 April in its financial year.
 */
export function isAfterAprilFirst(isoDate) {
  const parsed = parseDate(isoDate);
  if (!parsed) return false;
  const [, month, day] = parsed.split('-').map(Number);
  return !(month === 4 && day === 1);
}

/**
 * Format a start year (e.g. 2024) as "2024-25".
 */
export function formatFYFromStart(startYear) {
  const endTwo = String((startYear + 1) % 100).padStart(2, '0');
  return `${startYear}-${endTwo}`;
}

/**
 * Parse a financial year string like "2024-25".
 * Returns { startYear, label } or null if invalid.
 */
export function parseFY(raw) {
  if (typeof raw !== 'string') return null;
  const value = raw.trim();
  const match = /^(\d{4})-(\d{2})$/.exec(value);
  if (!match) return null;
  const startYear = Number(match[1]);
  const endTwo = Number(match[2]);
  if (startYear < 1800 || startYear > 2199) return null;
  if ((startYear + 1) % 100 !== endTwo) return null;
  return {
    startYear,
    label: formatFYFromStart(startYear),
  };
}

/**
 * Join a list of strings in plain English: "a", "a and b", "a, b and c".
 */
export function joinList(items) {
  if (!items || items.length === 0) return '';
  if (items.length === 1) return items[0];
  if (items.length === 2) return `${items[0]} and ${items[1]}`;
  return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
}

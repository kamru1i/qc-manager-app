import { formatBusinessDate, getBusinessDateParts, formatBusinessTime } from './businessDateTime';

export const formatDate = (dateString: string | null | undefined): string => {
  return formatBusinessDate(dateString);
};

export const formatDateTime = (isoString: string | null | undefined): string => {
  if (!isoString) return '—';
  try {
    if (typeof isoString === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(isoString)) {
      return formatBusinessDate(isoString);
    }
    const { day, month, year } = getBusinessDateParts(isoString);
    if (!day || !month || !year) {
      return String(isoString);
    }
    const timeStr = formatBusinessTime(isoString);
    return `${day}-${month}-${year}, ${timeStr}`;
  } catch {
    return String(isoString);
  }
};

export const escapeHtml = (unsafeStr: unknown): string => {
  if (unsafeStr === null || unsafeStr === undefined) return '';
  return unsafeStr
    .toString()
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
};

/**
 * Neutralizes Excel/CSV formula injection (cells starting with =, +, -, @, tab, or CR)
 * while preserving numeric values (including negative numbers like "-5" or "-12.5").
 */
export const sanitizeSpreadsheetCell = (value: unknown): string => {
  if (value === null || value === undefined) return '';
  const str = String(value);
  if (/^[=+\-@\t\r]/.test(str) && !/^-\d+(\.\d+)?$/.test(str.trim())) {
    return `'${str}`;
  }
  return str;
};


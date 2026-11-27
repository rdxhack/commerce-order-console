/** UTF-8 byte-order mark so Excel opens the file as UTF-8 (names, accents) instead of guessing a legacy code page. */
export const CSV_BOM = '﻿';

// Cells starting with these are interpreted as formulas by Excel/Sheets ("CSV injection"), e.g. a customer
// named =HYPERLINK("http://evil"). A leading apostrophe makes the spreadsheet treat the cell as plain text.
const FORMULA_START = /^[=+\-@\t\r]/;

/** RFC 4180 cell: quoted when it contains a comma, quote or line break; quotes doubled. */
export function csvCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  let text = value instanceof Date ? value.toISOString() : String(value);
  if (FORMULA_START.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export const csvRow = (cells: unknown[]) => `${cells.map(csvCell).join(',')}\r\n`;

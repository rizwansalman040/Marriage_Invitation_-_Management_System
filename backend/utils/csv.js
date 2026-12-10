'use strict';

/**
 * Formats one CSV cell. Quotes when needed and neutralizes spreadsheet formula
 * injection (cells starting with = + - @ are prefixed with an apostrophe).
 *
 * @param {*} value
 * @returns {string}
 */
function csvCell(value) {
  let text = value === null || value === undefined ? '' : String(value);
  if (/^\s*[=+\-@]|^[\t\r\n]/.test(text)) text = `'${text}`;
  if (/[",\n\r]/.test(text)) text = `"${text.replace(/"/g, '""')}"`;
  return text;
}

/**
 * Formats a row of cells as one CSV line (CRLF terminated).
 *
 * @param {Array<*>} cells
 * @returns {string}
 */
function csvRow(cells) {
  return `${cells.map(csvCell).join(',')}\r\n`;
}

module.exports = { csvCell, csvRow };

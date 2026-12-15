// True if text is a real calendar date written as YYYY-MM-DD (so "2026-02-30" and "banana" are rejected).
function isRealDate(text) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
  const date = new Date(text + 'T00:00:00Z');
  return !isNaN(date) && date.toISOString().slice(0, 10) === text;
}

module.exports = { isRealDate };

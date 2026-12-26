// Time-zone helpers.
// BUG (exercise): localDateForInstant ignores the timezone and uses the UTC date.

export function localDateForInstant(isoString, timeZone) {
  return String(isoString).slice(0, 10);
}

export function isValidTimeZone(timeZone) {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone });
    return typeof timeZone === 'string' && timeZone.length > 0;
  } catch {
    return false;
  }
}

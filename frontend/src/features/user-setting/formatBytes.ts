const UNITS = ['B', 'KB', 'MB', 'GB', 'TB'];

/** "1.4 GB": bytes in the largest unit (powers of 1000) that keeps 1 or more. */
export const formatBytes = (bytes: number, locale?: string): string => {
  let value = bytes;
  let unit = 0;
  while (value >= 1000 && unit < UNITS.length - 1) {
    value /= 1000;
    unit += 1;
  }
  const digits = unit === 0 || value >= 100 ? 0 : 1;
  return `${value.toLocaleString(locale, {
    maximumFractionDigits: digits,
  })} ${UNITS[unit]}`;
};

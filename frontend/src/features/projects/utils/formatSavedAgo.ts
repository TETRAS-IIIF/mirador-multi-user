/** "12 seconds ago", "3 minutes ago", in the interface language. */
export const formatSavedAgo = (
  lastSavedAt: number,
  now: number,
  language: string,
) => {
  const format = new Intl.RelativeTimeFormat(language, { numeric: 'auto' });
  const seconds = Math.max(0, Math.round((now - lastSavedAt) / 1000));
  if (seconds < 60) return format.format(-seconds, 'second');
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return format.format(-minutes, 'minute');
  return format.format(-Math.round(minutes / 60), 'hour');
};

const BROWSERS: [RegExp, string][] = [
  [/Edg\//, 'Edge'],
  [/OPR\/|Opera/, 'Opera'],
  [/Firefox\//, 'Firefox'],
  [/Chrome\/|CriOS\//, 'Chrome'],
  [/Safari\//, 'Safari'],
];

const SYSTEMS: [RegExp, string][] = [
  [/Android/, 'Android'],
  [/iPhone|iPad|iPod/, 'iOS'],
  [/Windows/, 'Windows'],
  [/Mac OS X|Macintosh/, 'macOS'],
  [/CrOS/, 'ChromeOS'],
  [/Linux/, 'Linux'],
];

const find = (agent: string, table: [RegExp, string][]) =>
  table.find(([pattern]) => pattern.test(agent))?.[1];

/**
 * "Firefox on Linux": the browser and system of a User-Agent header, for
 * people. Null when neither is recognised (scripts, unknown clients).
 */
export const describeUserAgent = (
  agent: string | null,
): { browser?: string; system?: string } | null => {
  if (!agent) return null;
  const browser = find(agent, BROWSERS);
  const system = find(agent, SYSTEMS);
  return browser || system ? { browser, system } : null;
};

import { useEffect, useState } from 'react';
import { getMyUsage, type UsageStatus } from './api.ts';

/** The user's own usage this month: on open, then after each answer. */
export function useMyUsage(running: boolean) {
  const [usage, setUsage] = useState<UsageStatus | null>(null);
  useEffect(() => {
    if (running) return;
    let cancelled = false;
    getMyUsage()
      .then((status) => !cancelled && setUsage(status))
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [running]);
  return usage;
}

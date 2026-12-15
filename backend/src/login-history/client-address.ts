import { isIPv4, isIPv6 } from 'net';

/**
 * The network of an address, not the address itself: IPv4 /24
 * (`203.0.113.0`), IPv6 /48 (`2001:db8:1::`). Enough to recognise where a
 * login came from, not to single out a device. Null when not an IP.
 */
export function truncateIp(ip: string | undefined | null): string | null {
  if (!ip) return null;
  const mapped = ip.startsWith('::ffff:') ? ip.slice(7) : ip;
  if (isIPv4(mapped)) {
    return mapped.split('.').slice(0, 3).concat('0').join('.');
  }
  if (isIPv6(ip)) {
    const [head] = ip.split('%');
    const [left, right = ''] = head.split('::');
    const leftGroups = left ? left.split(':') : [];
    const rightGroups = right ? right.split(':') : [];
    const missing = 8 - leftGroups.length - rightGroups.length;
    const groups = head.includes('::')
      ? [...leftGroups, ...Array(missing).fill('0'), ...rightGroups]
      : leftGroups;
    return (
      groups
        .slice(0, 3)
        .map((g) => g.replace(/^0+(?=.)/, '').toLowerCase())
        .join(':') + '::'
    );
  }
  return null;
}

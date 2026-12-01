import { isIP } from 'node:net';

/**
 * Address ranges the backend never connects to when it fetches a URL given
 * by a user: loopback, private, link-local, CGNAT, multicast, reserved and
 * documentation ranges, IPv6 unique-local and link-local. IPv6 forms that
 * embed an IPv4 address (mapped, compatible, NAT64, 6to4) are checked on
 * that IPv4 address.
 */
const BLOCKED_V4: [string, number][] = [
  ['0.0.0.0', 8], // "this" network
  ['10.0.0.0', 8], // private
  ['100.64.0.0', 10], // carrier-grade NAT
  ['127.0.0.0', 8], // loopback
  ['169.254.0.0', 16], // link-local, cloud metadata
  ['172.16.0.0', 12], // private
  ['192.0.0.0', 24], // IETF protocol assignments
  ['192.0.2.0', 24], // documentation
  ['192.88.99.0', 24], // 6to4 relay anycast
  ['192.168.0.0', 16], // private
  ['198.18.0.0', 15], // benchmarking
  ['198.51.100.0', 24], // documentation
  ['203.0.113.0', 24], // documentation
  ['224.0.0.0', 4], // multicast
  ['240.0.0.0', 4], // reserved, broadcast
];

const BLOCKED_V6: [string, number][] = [
  ['::', 128], // unspecified
  ['::1', 128], // loopback
  ['64:ff9b:1::', 48], // local-use NAT64
  ['100::', 64], // discard
  ['2001::', 32], // Teredo
  ['2001:db8::', 32], // documentation
  ['fc00::', 7], // unique local
  ['fe80::', 10], // link-local
  ['fec0::', 10], // site-local (deprecated)
  ['ff00::', 8], // multicast
];

/** Prefixes whose last 32 bits are an IPv4 address. */
const EMBEDDED_V4_LAST32: [string, number][] = [
  ['::ffff:0:0', 96], // IPv4-mapped
  ['::', 96], // IPv4-compatible (deprecated)
  ['64:ff9b::', 96], // NAT64
];

function v4ToBytes(address: string): number[] {
  return address.split('.').map(Number);
}

/** 16 bytes of an IPv6 address (zone id ignored, dotted tail allowed). */
function v6ToBytes(address: string): number[] {
  let text = address.split('%')[0].toLowerCase();
  const tail: number[] = [];
  const dotted = text.match(/^(.*:)(\d+\.\d+\.\d+\.\d+)$/);
  if (dotted) {
    text = `${dotted[1]}0:0`;
    tail.push(...v4ToBytes(dotted[2]));
  }
  const [head, rest] = text.split('::');
  const headGroups = head ? head.split(':') : [];
  const restGroups = rest !== undefined && rest !== '' ? rest.split(':') : [];
  const missing = 8 - headGroups.length - restGroups.length;
  const groups =
    rest === undefined
      ? headGroups
      : [...headGroups, ...Array(missing).fill('0'), ...restGroups];
  const bytes = groups.flatMap((group) => {
    const value = parseInt(group, 16);
    return [value >> 8, value & 0xff];
  });
  if (tail.length) bytes.splice(12, 4, ...tail);
  return bytes;
}

function inPrefix(bytes: number[], prefix: number[], bits: number): boolean {
  for (let i = 0; i < bits; i++) {
    const byte = i >> 3;
    const mask = 0x80 >> (i & 7);
    if ((bytes[byte] & mask) !== (prefix[byte] & mask)) return false;
  }
  return true;
}

function isBlockedV4(bytes: number[]): boolean {
  return BLOCKED_V4.some(([net, bits]) =>
    inPrefix(bytes, v4ToBytes(net), bits),
  );
}

function isBlockedV6(bytes: number[]): boolean {
  if (
    EMBEDDED_V4_LAST32.some(([net, bits]) =>
      inPrefix(bytes, v6ToBytes(net), bits),
    )
  ) {
    // Checked as the embedded IPv4 address, except "::" and "::1" themselves.
    if (bytes.slice(0, 15).every((b) => b === 0) && bytes[15] <= 1) {
      return true;
    }
    return isBlockedV4(bytes.slice(12, 16));
  }
  if (inPrefix(bytes, v6ToBytes('2002::'), 16)) {
    // 6to4: the IPv4 address is in bits 16-47.
    return isBlockedV4(bytes.slice(2, 6));
  }
  return BLOCKED_V6.some(([net, bits]) =>
    inPrefix(bytes, v6ToBytes(net), bits),
  );
}

/**
 * Whether an IP address (v4 or v6, without brackets) may not be connected
 * to. Anything that is not a valid IP address is refused.
 */
export function isBlockedAddress(address: string): boolean {
  const plain = address.replace(/^\[|\]$/g, '');
  const version = isIP(plain.split('%')[0]);
  if (version === 4) return isBlockedV4(v4ToBytes(plain));
  if (version === 6) return isBlockedV6(v6ToBytes(plain));
  return true;
}

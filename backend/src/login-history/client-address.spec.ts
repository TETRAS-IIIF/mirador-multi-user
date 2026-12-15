import { truncateIp } from './client-address';
import { loginHistorySize } from './login-history.service';

describe('truncateIp', () => {
  it.each([
    ['203.0.113.42', '203.0.113.0'],
    ['::ffff:198.51.100.7', '198.51.100.0'],
    ['2001:db8:abcd:12:1:2:3:4', '2001:db8:abcd::'],
    ['2001:0db8:0001::1', '2001:db8:1::'],
    ['::1', '0:0:0::'],
    ['fe80::1%eth0', 'fe80:0:0::'],
  ])('%s → %s', (ip, network) => {
    expect(truncateIp(ip)).toBe(network);
  });

  it.each([undefined, null, '', 'not an ip', '999.1.1.1'])(
    'gives null for %p',
    (ip) => {
      expect(truncateIp(ip)).toBeNull();
    },
  );
});

describe('loginHistorySize', () => {
  it.each([
    [undefined, 20],
    ['', 20],
    ['5', 5],
    ['0', 0],
    ['-1', 20],
    ['abc', 20],
    ['1000', 200],
  ])('%p → %d', (value, size) => {
    expect(loginHistorySize(value)).toBe(size);
  });
});

import { BlockList, isIP } from 'node:net';

/** Every range that is not a place on the public internet: loopback, private, link-local, shared, documentation, multicast and reserved ones. */
const NOT_PUBLIC = new BlockList();
const V4: readonly string[] = [
  '0.0.0.0/8',
  '10.0.0.0/8',
  '100.64.0.0/10',
  '127.0.0.0/8',
  '169.254.0.0/16',
  '172.16.0.0/12',
  '192.0.0.0/24',
  '192.0.2.0/24',
  '192.88.99.0/24',
  '192.168.0.0/16',
  '198.18.0.0/15',
  '198.51.100.0/24',
  '203.0.113.0/24',
  '224.0.0.0/4',
  '240.0.0.0/4',
];
const V6: readonly string[] = [
  '::/128',
  '::1/128',
  // Addresses that carry an IPv4 address inside: compatible, translated, 6to4 and Teredo. None of them is needed to reach a GIF host, and each one could hide a private address. The mapped ones are refused by `isPublicAddress` itself, because a list of ranges would also match every plain IPv4 address.
  '::/96',
  '64:ff9b::/96',
  '64:ff9b:1::/48',
  '100::/64',
  '2001::/32',
  '2001:db8::/32',
  '2002::/16',
  'fc00::/7',
  'fe80::/10',
  'fec0::/10',
  'ff00::/8',
];

/** Adds a range written as `network/prefix` to the list. */
function addRange(range: string, type: 'ipv4' | 'ipv6'): void {
  const [network = '', prefix = ''] = range.split('/');
  NOT_PUBLIC.addSubnet(network, Number(prefix), type);
}
for (const range of V4) {addRange(range, 'ipv4');}
for (const range of V6) {addRange(range, 'ipv6');}

/** The families that `isIP` answers with, after 0 for a text that is not an address. */
const IP_V4 = 4;
const IP_V6 = 6;

/** Whether `address` is an IP address that is on the public internet. Whatever is not an address at all is not public. */
export function isPublicAddress(address: string): boolean {
  const family = isIP(address);
  if (family === 0 || address.includes('%')) {return false;}
  if (family === IP_V6 && /^(?:0{0,4}:){2,5}ffff:/i.test(address)) {return false;}
  return !NOT_PUBLIC.check(address, family === IP_V4 ? 'ipv4' : 'ipv6');
}

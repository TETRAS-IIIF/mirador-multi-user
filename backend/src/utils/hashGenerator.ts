import * as crypto from 'node:crypto';

export function generateAlphanumericSHA1Hash(stringToHash: string): string {
  const hash = crypto.createHash('sha1').update(stringToHash).digest('hex');
  return hash;
}

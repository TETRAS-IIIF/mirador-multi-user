import * as crypto from 'node:crypto';

export function generateAlphanumericSHA1Hash(stringToHash: string): string {
  const hash = crypto.createHash('sha1').update(stringToHash).digest('hex');
  return hash;
}

/**
 * Name of a new upload folder: 40 random hex characters, the same length as
 * the SHA-1 names of existing folders, but neither guessable nor chosen by a
 * client.
 */
export function generateRandomFolderName(): string {
  return crypto.randomBytes(20).toString('hex');
}

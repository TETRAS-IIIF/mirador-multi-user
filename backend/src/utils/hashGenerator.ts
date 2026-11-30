import * as crypto from 'crypto';

/**
 * Name of a new public folder (uploads, created manifests, snapshots).
 * 40 random hex characters: same shape as the SHA1 names of existing
 * folders, but not derivable from the file name and the upload time.
 */
export function generateRandomHash(): string {
  return crypto.randomBytes(20).toString('hex');
}

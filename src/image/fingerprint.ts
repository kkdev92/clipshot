/**
 * Telling whether a file still is the one that was saved
 */

import { createHash } from 'crypto';

/** The same for the same data, and for no other. */
export function fingerprintOf(data: Uint8Array): string {
  return createHash('sha256').update(data).digest('hex');
}

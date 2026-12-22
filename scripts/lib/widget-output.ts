import { lstat } from 'node:fs/promises';
import { join } from 'node:path';

// The fallback layout used to store generated documents next to browser
// assets. Never erase or redistribute an existing publication on a rebuild.
export async function assertWidgetOutput(root: string) {
  const documents = join(root, 'cloud-overlay', 'documents');
  try {
    await lstat(documents);
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return;
    throw error;
  }
  throw new Error('Existing widget documents in ' + documents + '. Use a clean packaging checkout.');
}

/** Flag namespaces and keys that hold GM-only data and never leave the host. */
export function isGmFlagKey(key: string): boolean {
  const lower = key.toLowerCase();
  return lower === 'gm' || lower === '__gm' || lower.startsWith('_gm') || lower === 'secret';
}

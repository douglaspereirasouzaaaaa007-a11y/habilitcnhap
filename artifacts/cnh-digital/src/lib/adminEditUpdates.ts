/** Form defaults are display values, not permission to overwrite legacy data. */
export function buildEditUpdates(current: Record<string, unknown>, initial: Record<string, unknown>) {
  const updates: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(current)) {
    if (JSON.stringify(value) === JSON.stringify(initial[key])) continue;
    updates[key] = value === "" || value === undefined ? null : value;
  }
  return updates;
}

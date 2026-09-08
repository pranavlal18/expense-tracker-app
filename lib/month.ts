export function toMonthKey(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

/** Local calendar day (yyyy-MM-dd) from the device timezone. Never use UTC slices for "today". */
export function toTodayLocalKey(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Map a stored ISO timestamp to a yyyy-MM-dd form value, falling back to local today. */
export function dayInputFromISO(iso?: string): string {
  if (iso) {
    const day = iso.slice(0, 10);
    if (/^\d{4}-\d{2}-\d{2}$/.test(day)) return day;
  }
  return toTodayLocalKey();
}

/** Pin a calendar day to noon UTC so UTC-slice keys stay on the right day in every timezone. */
export function toNoonISO(dayKey: string): string {
  return `${dayKey}T12:00:00.000Z`;
}

export function shiftMonth(monthKey: string, delta: number): string {
  const [y, m] = monthKey.split('-').map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  return toMonthKey(d);
}

import type { Expense } from '../types/expense';
// ISO noon-anchor convention: dates are stored as full ISO strings anchored at
// noon UTC (`${day}T12:00:00.000Z`) so that a plain slice keeps the calendar day
// stable across timezones. Keep slice-based keys verbatim.

export function toMonthKey(iso: string): string { return iso.slice(0,7); }
export function toDayKey(iso: string): string { return iso.slice(0,10); }
export function getMonthlyTotal(expenses: Expense[], monthKey: string): number {
  return expenses.filter(e=>toMonthKey(e.date)===monthKey).reduce((s,e)=>s+e.amount,0);
}
export function groupByCategory(expenses: Expense[]): Record<string, number> {
  const m: Record<string, number> = {};
  for (const e of expenses) m[e.category]=(m[e.category]??0)+e.amount;
  return m;
}
export function getExpensesByDate(expenses: Expense[], dayKey: string): Expense[] {
  return expenses.filter(e=>toDayKey(e.date)===dayKey);
}
export function getDayTotal(expenses: Expense[], dayKey: string): number {
  return getExpensesByDate(expenses, dayKey).reduce((s,e)=>s+e.amount,0);
}

// Minor currency unit conversion (paise = rupees * 100)
export function minorUnits(amount: number): number {
  return Math.round(amount * 100);
}
export function rupees(minor: number): number {
  return minor / 100;
}

// Equal split with deterministic rounding.
// The payer always gets the remainder to ensure total is exact.
export function splitEqualAmount(total: number, participantCount: number): { personId: string; shareRupees: number }[] {
  const totalMinor = minorUnits(total);
  const baseShareMinor = Math.floor(totalMinor / participantCount);
  const remainderMinor = totalMinor % participantCount;
  const shares: { personId: string; shareRupees: number }[] = [];
  for (let i = 0; i < participantCount; i++) {
    const shareMinor = baseShareMinor + (i < participantCount - 1 ? 0 : remainderMinor);
    const shareRupees = rupees(shareMinor);
    shares.push({ personId: `p${i}`, shareRupees });
  }
  return shares;
}

// Custom split validation.
// shares: array of { personId, shareRupees }
// Returns array of { personId, success, shareMinor }
export function splitCustomAmount(
  total: number,
  shares: { personId: string; shareRupees: number }[]
): { personId: string; success: boolean; shareMinor: number }[] {
  const totalMinor = minorUnits(total);
  const givenMinor = shares.reduce((sum, s) => sum + minorUnits(s.shareRupees), 0);
  if (givenMinor !== totalMinor) {
    return shares.map((s) => ({ personId: s.personId, success: false, shareMinor: minorUnits(s.shareRupees) }));
  }
  return shares.map((s) => ({ personId: s.personId, success: true, shareMinor: minorUnits(s.shareRupees) }));
}

// Validate that shares sum to total.
export function validateSplit(
  total: number,
  shares: { personId: string; shareRupees: number }[]
): { valid: boolean; message: string } {
  if (typeof total !== 'number' || !isFinite(total) || total < 0) {
    return { valid: false, message: 'Total must be a non-negative finite number' };
  }
  for (const s of shares) {
    if (typeof s.shareRupees !== 'number' || !isFinite(s.shareRupees) || s.shareRupees < 0) {
      return { valid: false, message: `Invalid share amount for person ${s.personId || 'unknown'}: must be non-negative finite number` };
    }
  }
  const result = splitCustomAmount(total, shares);
  const allValid = result.every((r) => r.success);
  if (allValid) {
    return { valid: true, message: 'Split is valid' };
  }
  const invalid = result.find((r) => !r.success);
  if (!invalid) return { valid: false, message: 'Split validation failed' };
  return { valid: false, message: `Share for ${invalid.personId} exceeds total` };
}

// Calculate each person's share from a record of shares.
// personShares: { [personId]: shareRupees } from previous splits.
export function calculatePersonShare(
  total: number,
  personShares: Record<string, number>,
  participantCount: number
): Record<string, number> {
  const totalMinor = minorUnits(total);
  const allocatedMinor: Record<string, number> = {};
  let allocatedTotalMinor = 0;
  for (const [personId, shareRupees] of Object.entries(personShares)) {
    const shareMinor = minorUnits(shareRupees);
    allocatedMinor[personId] = shareMinor;
    allocatedTotalMinor += shareMinor;
  }
  // Distribute remainder to make whole.
  const remainderMinor = totalMinor - allocatedTotalMinor;
  if (remainderMinor !== 0 && Object.keys(allocatedMinor).length > 0) {
    const firstPerson = Object.keys(allocatedMinor)[0];
    allocatedMinor[firstPerson] = allocatedMinor[firstPerson] + remainderMinor;
  }
  const result: Record<string, number> = {};
  for (const [personId, shareMinor] of Object.entries(allocatedMinor)) {
    result[personId] = rupees(shareMinor);
  }
  return result;
}

// Group summary for a split expense.
export function splitSummary(
  total: number,
  shares: { personId: string; shareRupees: number }[]
): { totalRupees: number; sharesRupees: Record<string, number>; valid: boolean } {
  const validation = validateSplit(total, shares);
  if (!validation.valid) {
    return { totalRupees: total, sharesRupees: {}, valid: false };
  }
  const sharesRupees: Record<string, number> = {};
  for (const s of shares) {
    sharesRupees[s.personId] = s.shareRupees;
  }
  return {
    totalRupees: total,
    sharesRupees,
    valid: true,
  };
}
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

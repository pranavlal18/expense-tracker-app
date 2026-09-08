import type { Expense } from '../types/expense';
import { getDayTotal, toDayKey } from './expenses';

export type MarkedDate = {
  marked?: boolean;
  dotColor?: string;
  selected?: boolean;
  selectedColor?: string;
};

export function buildMarkedDates(
  expenses: Expense[],
  selected: string
): Record<string, MarkedDate> {
  const marked: Record<string, MarkedDate> = {};
  const seen = new Set<string>();
  for (const e of expenses) {
    const day = toDayKey(e.date);
    if (seen.has(day)) continue;
    seen.add(day);
    const total = getDayTotal(expenses, day);
    if (total > 0) {
      marked[day] = { marked: true, dotColor: '#1D4ED8' };
    }
  }
  const prev = marked[selected] ?? {};
  marked[selected] = { ...prev, selected: true, selectedColor: '#1D4ED8' };
  return marked;
}

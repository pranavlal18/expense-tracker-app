import type { Expense } from '../types/expense';
import {
  getDayTotal,
  getMonthlyTotal,
  groupByCategory,
  toDayKey,
  toMonthKey,
} from './expenses';
import { shiftMonth } from './month';

const WEEKDAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;

/**
 * Returns the number of days in the specified month (monthKey format: 'yyyy-MM').
 */
export function daysInMonth(monthKey: string): number {
  const parts = monthKey.split('-');
  if (parts.length < 2) return 0;
  const y = Number(parts[0]);
  const m = Number(parts[1]);
  if (!Number.isFinite(y) || !Number.isFinite(m) || m < 1 || m > 12) return 0;
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

/**
 * Returns daily totals for every day in the month (1 to daysInMonth).
 * Each entry has the day number, total for that day, and the dayKey (yyyy-MM-dd).
 * Matches expenses using toDayKey.
 */
export function getDailyTotals(
  expenses: Expense[],
  monthKey: string
): { day: number; total: number; dayKey: string }[] {
  const count = daysInMonth(monthKey);
  const result: { day: number; total: number; dayKey: string }[] = [];

  for (let day = 1; day <= count; day++) {
    const dayKey = `${monthKey}-${String(day).padStart(2, '0')}`;
    const total = expenses
      .filter((e) => toDayKey(e.date) === dayKey)
      .reduce((sum, e) => sum + e.amount, 0);
    result.push({ day, total, dayKey });
  }

  return result;
}

/**
 * Returns total expenses for each of the given months.
 */
export function getMonthlyTotals(
  expenses: Expense[],
  months: string[]
): { month: string; total: number }[] {
  return months.map((month) => ({
    month,
    total: getMonthlyTotal(expenses, month),
  }));
}

/**
 * Returns `count` month keys ending with `currentMonth`.
 */
export function getTrailingMonths(currentMonth: string, count: number): string[] {
  if (count <= 0) return [];
  const result: string[] = [];
  for (let i = 0; i < count; i++) {
    const delta = i - count + 1;
    result.push(shiftMonth(currentMonth, delta));
  }
  return result;
}

/**
 * Groups expenses by category for each of the given months.
 */
export function getCategoryTrend(
  expenses: Expense[],
  months: string[]
): { month: string; categories: Record<string, number> }[] {
  return months.map((month) => {
    const filtered = expenses.filter((e) => toMonthKey(e.date) === month);
    return {
      month,
      categories: groupByCategory(filtered),
    };
  });
}

/**
 * Returns 7 entries (Sun=0 through Sat=6) with the average daily spend per weekday.
 * For each day in the month, determine its weekday, accumulate totals and counts, then divide.
 * Only count days that have at least one expense.
 */
export function getWeekdayAverages(
  expenses: Expense[],
  monthKey: string
): { weekday: number; label: string; average: number }[] {
  const parts = monthKey.split('-');
  const y = Number(parts[0]);
  const m = Number(parts[1]);
  const count = daysInMonth(monthKey);

  const weekdayTotals = [0, 0, 0, 0, 0, 0, 0];
  const weekdayCounts = [0, 0, 0, 0, 0, 0, 0];

  for (let day = 1; day <= count; day++) {
    const dayKey = `${monthKey}-${String(day).padStart(2, '0')}`;
    const dayExpenses = expenses.filter((e) => toDayKey(e.date) === dayKey);
    if (dayExpenses.length > 0) {
      const dayTotal = dayExpenses.reduce((sum, e) => sum + e.amount, 0);
      const weekday = new Date(Date.UTC(y, m - 1, day, 12, 0, 0)).getUTCDay();
      weekdayTotals[weekday] += dayTotal;
      weekdayCounts[weekday] += 1;
    }
  }

  return WEEKDAY_LABELS.map((label, weekday) => {
    const dayCount = weekdayCounts[weekday];
    const total = weekdayTotals[weekday];
    return {
      weekday,
      label,
      average: dayCount > 0 ? total / dayCount : 0,
    };
  });
}

/**
 * Tracks cumulative spend and even-pace reference for each day in the month.
 * pace = (monthTotal / daysInMonth) * day.
 */
export function getCumulativeSpend(
  expenses: Expense[],
  monthKey: string
): { day: number; cumulative: number; pace: number }[] {
  const count = daysInMonth(monthKey);
  if (count <= 0) return [];

  const monthTotal = getMonthlyTotal(expenses, monthKey);
  const result: { day: number; cumulative: number; pace: number }[] = [];
  let runningSpend = 0;

  for (let day = 1; day <= count; day++) {
    const dayKey = `${monthKey}-${String(day).padStart(2, '0')}`;
    const dayTotal = getDayTotal(expenses, dayKey);
    runningSpend += dayTotal;
    const pace = (monthTotal / count) * day;
    result.push({
      day,
      cumulative: runningSpend,
      pace,
    });
  }

  return result;
}

/**
 * Returns top expenses in monthKey sorted by amount descending, limited to `limit` (default 5).
 */
export function getTopExpenses(
  expenses: Expense[],
  monthKey: string,
  limit: number = 5
): Expense[] {
  return expenses
    .filter((e) => toMonthKey(e.date) === monthKey)
    .sort((a, b) => b.amount - a.amount)
    .slice(0, Math.max(0, limit));
}

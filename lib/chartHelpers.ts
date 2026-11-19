import type { Expense } from '../types/expense';
import type { SharedExpense } from '../types/ledger';
import {
  getDayTotal,
  getMonthlyTotal,
  groupByCategory,
  toDayKey,
  toMonthKey,
} from './expenses';
import { shiftMonth } from './month';
import {
  getPersonalSpendingMinor,
  groupByCategoryPersonal,
} from './analytics';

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
 * Each entry has the day number, total personal spend for that day, and the dayKey (yyyy-MM-dd).
 * When sharedExpensesMap is provided, calculates user's personal consumption share in minor units (paise).
 */
export function getDailyTotals(
  expenses: Expense[],
  monthKey: string,
  sharedExpensesMap?: Record<string, SharedExpense>
): { day: number; total: number; dayKey: string }[] {
  const count = daysInMonth(monthKey);
  if (count <= 0) return [];
  const result: { day: number; total: number; dayKey: string }[] = [];

  for (let day = 1; day <= count; day++) {
    const dayKey = `${monthKey}-${String(day).padStart(2, '0')}`;
    const dayExpenses = expenses.filter((e) => toDayKey(e.date) === dayKey);
    const dayMinor = dayExpenses.reduce(
      (sum, e) => sum + getPersonalSpendingMinor(e, sharedExpensesMap?.[e.id]),
      0
    );
    result.push({ day, total: dayMinor / 100, dayKey });
  }

  return result;
}

/**
 * Returns total personal spending for each of the given months.
 * When sharedExpensesMap is provided, calculates personal consumption in minor units (paise).
 */
export function getMonthlyTotals(
  expenses: Expense[],
  months: string[],
  sharedExpensesMap?: Record<string, SharedExpense>
): { month: string; total: number }[] {
  return months.map((month) => {
    const monthExpenses = expenses.filter((e) => toMonthKey(e.date) === month);
    const totalMinor = monthExpenses.reduce(
      (sum, e) => sum + getPersonalSpendingMinor(e, sharedExpensesMap?.[e.id]),
      0
    );
    return {
      month,
      total: totalMinor / 100,
    };
  });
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
 * Groups personal spending by category for each of the given months.
 */
export function getCategoryTrend(
  expenses: Expense[],
  months: string[],
  sharedExpensesMap?: Record<string, SharedExpense>
): { month: string; categories: Record<string, number> }[] {
  return months.map((month) => {
    const filtered = expenses.filter((e) => toMonthKey(e.date) === month);
    return {
      month,
      categories: groupByCategoryPersonal(filtered, sharedExpensesMap ?? {}),
    };
  });
}

/**
 * Returns 7 entries (Sun=0 through Sat=6) with the average daily personal spend per weekday.
 * For each day in the month, determine its weekday, accumulate personal spend and active days, then divide.
 * Only counts days that have at least one active personal expense.
 */
export function getWeekdayAverages(
  expenses: Expense[],
  monthKey: string,
  sharedExpensesMap?: Record<string, SharedExpense>
): { weekday: number; label: string; average: number }[] {
  const parts = monthKey.split('-');
  const y = Number(parts[0]);
  const m = Number(parts[1]);
  const count = daysInMonth(monthKey);
  if (count <= 0) {
    return WEEKDAY_LABELS.map((label, weekday) => ({ weekday, label, average: 0 }));
  }

  const weekdayTotalsMinor = [0, 0, 0, 0, 0, 0, 0];
  const weekdayCounts = [0, 0, 0, 0, 0, 0, 0];

  for (let day = 1; day <= count; day++) {
    const dayKey = `${monthKey}-${String(day).padStart(2, '0')}`;
    const dayExpenses = expenses.filter((e) => toDayKey(e.date) === dayKey);
    const dayPersonalMinor = dayExpenses.reduce(
      (sum, e) => sum + getPersonalSpendingMinor(e, sharedExpensesMap?.[e.id]),
      0
    );
    if (dayPersonalMinor > 0) {
      const weekday = new Date(Date.UTC(y, m - 1, day, 12, 0, 0)).getUTCDay();
      weekdayTotalsMinor[weekday] += dayPersonalMinor;
      weekdayCounts[weekday] += 1;
    }
  }

  return WEEKDAY_LABELS.map((label, weekday) => {
    const dayCount = weekdayCounts[weekday];
    const totalMinor = weekdayTotalsMinor[weekday];
    return {
      weekday,
      label,
      average: dayCount > 0 ? totalMinor / dayCount / 100 : 0,
    };
  });
}

/**
 * Tracks cumulative personal spend and even-pace reference for each day in the month.
 * pace = (personalMonthTotal / daysInMonth) * day.
 */
export function getCumulativeSpend(
  expenses: Expense[],
  monthKey: string,
  sharedExpensesMap?: Record<string, SharedExpense>
): { day: number; cumulative: number; pace: number }[] {
  const count = daysInMonth(monthKey);
  if (count <= 0) return [];

  const monthExpenses = expenses.filter((e) => toMonthKey(e.date) === monthKey);
  const monthTotalMinor = monthExpenses.reduce(
    (sum, e) => sum + getPersonalSpendingMinor(e, sharedExpensesMap?.[e.id]),
    0
  );
  const monthTotal = monthTotalMinor / 100;

  const result: { day: number; cumulative: number; pace: number }[] = [];
  let runningSpendMinor = 0;

  for (let day = 1; day <= count; day++) {
    const dayKey = `${monthKey}-${String(day).padStart(2, '0')}`;
    const dayExpenses = expenses.filter((e) => toDayKey(e.date) === dayKey);
    const daySpendMinor = dayExpenses.reduce(
      (sum, e) => sum + getPersonalSpendingMinor(e, sharedExpensesMap?.[e.id]),
      0
    );
    runningSpendMinor += daySpendMinor;
    const pace = (monthTotal / count) * day;
    result.push({
      day,
      cumulative: runningSpendMinor / 100,
      pace,
    });
  }

  return result;
}

export interface TopExpenseItem extends Expense {
  personalAmount: number;
  originalAmount: number;
  isShared: boolean;
}

/**
 * Returns top expenses in monthKey ranked by personal share descending, limited to `limit` (default 5).
 * Does not mutate original Expense records.
 * Excludes generated loan repayment expenses (personal share = 0).
 */
export function getTopExpenses(
  expenses: Expense[],
  monthKey: string,
  limit: number = 5,
  sharedExpensesMap?: Record<string, SharedExpense>
): TopExpenseItem[] {
  const monthExpenses = expenses.filter((e) => toMonthKey(e.date) === monthKey);

  const mapped: TopExpenseItem[] = monthExpenses.map((e) => {
    const se = sharedExpensesMap?.[e.id];
    const personalMinor = getPersonalSpendingMinor(e, se);
    const personalAmount = personalMinor / 100;
    const isShared = Boolean(se && se.status === 'active');
    return {
      ...e,
      personalAmount,
      originalAmount: e.amount,
      isShared,
    };
  });

  return mapped
    .filter((item) => item.personalAmount > 0)
    .sort((a, b) => b.personalAmount - a.personalAmount)
    .slice(0, Math.max(0, limit));
}

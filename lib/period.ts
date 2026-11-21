import type { Expense } from '../types/expense';

export type Period = 'Daily' | 'Weekly' | 'Monthly';

export function periodStartDate(period: Period, todayKey: string, monthKey: string): string {
  if (period === 'Daily') return todayKey;
  if (period === 'Weekly') {
    const d = new Date(`${todayKey}T00:00:00.000Z`);
    d.setUTCDate(d.getUTCDate() - 6);
    return d.toISOString().slice(0, 10);
  }
  return `${monthKey}-01`;
}

export function filterByPeriod(
  expenses: Expense[],
  period: Period,
  todayKey: string,
  monthKey: string,
): Expense[] {
  const start = periodStartDate(period, todayKey, monthKey);
  return expenses
    .filter((e) => {
      const day = e.date.slice(0, 10);
      if (period === 'Monthly') return day.startsWith(monthKey);
      return day >= start && day <= todayKey;
    })
    .sort((a, b) => b.date.localeCompare(a.date));
}

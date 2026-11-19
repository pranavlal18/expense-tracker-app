import {
  daysInMonth,
  getDailyTotals,
  getMonthlyTotals,
  getTrailingMonths,
  getCategoryTrend,
  getWeekdayAverages,
  getCumulativeSpend,
  getTopExpenses,
} from '../lib/chartHelpers';
import type { Expense } from '../types/expense';

const makeExpense = (
  id: string,
  amount: number,
  category: string,
  date: string,
  note?: string
): Expense => ({
  id,
  amount,
  category,
  date,
  note,
  createdAt: date,
  updatedAt: date,
});

describe('daysInMonth', () => {
  it('returns 31 for January and 28 for February 2026', () => {
    expect(daysInMonth('2026-01')).toBe(31);
    expect(daysInMonth('2026-02')).toBe(28);
  });

  it('handles leap year February', () => {
    expect(daysInMonth('2024-02')).toBe(29);
    expect(daysInMonth('2020-02')).toBe(29);
  });

  it('handles 30-day months', () => {
    expect(daysInMonth('2026-04')).toBe(30);
    expect(daysInMonth('2026-06')).toBe(30);
    expect(daysInMonth('2026-09')).toBe(30);
    expect(daysInMonth('2026-11')).toBe(30);
  });

  it('handles invalid month strings gracefully', () => {
    expect(daysInMonth('')).toBe(0);
    expect(daysInMonth('invalid')).toBe(0);
  });
});

describe('getDailyTotals', () => {
  const expenses: Expense[] = [
    makeExpense('1', 100, 'Food', '2026-09-01T12:00:00.000Z'),
    makeExpense('2', 50, 'Transport', '2026-09-01T12:00:00.000Z'),
    makeExpense('3', 200, 'Shopping', '2026-09-15T12:00:00.000Z'),
    makeExpense('4', 500, 'Bills', '2026-08-15T12:00:00.000Z'), // different month
  ];

  it('returns one entry per day of the month', () => {
    const daily = getDailyTotals(expenses, '2026-09');
    expect(daily).toHaveLength(30);
    expect(daily[0]).toEqual({ day: 1, total: 150, dayKey: '2026-09-01' });
    expect(daily[14]).toEqual({ day: 15, total: 200, dayKey: '2026-09-15' });
    expect(daily[1]).toEqual({ day: 2, total: 0, dayKey: '2026-09-02' });
  });

  it('returns empty array for invalid monthKey', () => {
    expect(getDailyTotals(expenses, '')).toEqual([]);
  });
});

describe('getMonthlyTotals', () => {
  const expenses: Expense[] = [
    makeExpense('1', 100, 'Food', '2026-07-10T12:00:00.000Z'),
    makeExpense('2', 200, 'Transport', '2026-08-15T12:00:00.000Z'),
    makeExpense('3', 300, 'Bills', '2026-09-01T12:00:00.000Z'),
    makeExpense('4', 150, 'Food', '2026-09-20T12:00:00.000Z'),
  ];

  it('computes monthly totals for requested months', () => {
    const totals = getMonthlyTotals(expenses, ['2026-07', '2026-08', '2026-09', '2026-10']);
    expect(totals).toEqual([
      { month: '2026-07', total: 100 },
      { month: '2026-08', total: 200 },
      { month: '2026-09', total: 450 },
      { month: '2026-10', total: 0 },
    ]);
  });
});

describe('getTrailingMonths', () => {
  it('returns count months ending with currentMonth', () => {
    expect(getTrailingMonths('2026-09', 3)).toEqual(['2026-07', '2026-08', '2026-09']);
  });

  it('handles year wraparound', () => {
    expect(getTrailingMonths('2026-02', 4)).toEqual(['2025-11', '2025-12', '2026-01', '2026-02']);
  });

  it('handles count 1 and count <= 0', () => {
    expect(getTrailingMonths('2026-09', 1)).toEqual(['2026-09']);
    expect(getTrailingMonths('2026-09', 0)).toEqual([]);
    expect(getTrailingMonths('2026-09', -2)).toEqual([]);
  });
});

describe('getCategoryTrend', () => {
  const expenses: Expense[] = [
    makeExpense('1', 100, 'Food', '2026-08-10T12:00:00.000Z'),
    makeExpense('2', 50, 'Transport', '2026-08-20T12:00:00.000Z'),
    makeExpense('3', 200, 'Food', '2026-09-05T12:00:00.000Z'),
  ];

  it('groups categories per month', () => {
    const trend = getCategoryTrend(expenses, ['2026-08', '2026-09', '2026-10']);
    expect(trend).toEqual([
      { month: '2026-08', categories: { Food: 100, Transport: 50 } },
      { month: '2026-09', categories: { Food: 200 } },
      { month: '2026-10', categories: {} },
    ]);
  });
});

describe('getWeekdayAverages', () => {
  // September 2026:
  // Sep 1 is Tuesday (2)
  // Sep 2 is Wednesday (3)
  // Sep 8 is Tuesday (2)
  // Sep 15 is Tuesday (2)
  const expenses: Expense[] = [
    // Tuesday Sep 1: two expenses totaling 150
    makeExpense('1', 100, 'Food', '2026-09-01T12:00:00.000Z'),
    makeExpense('2', 50, 'Transport', '2026-09-01T12:00:00.000Z'),
    // Tuesday Sep 8: one expense of 250
    makeExpense('3', 250, 'Shopping', '2026-09-08T12:00:00.000Z'),
    // Wednesday Sep 2: one expense of 300
    makeExpense('4', 300, 'Bills', '2026-09-02T12:00:00.000Z'),
  ];

  it('returns 7 weekday entries (Sun=0 to Sat=6) with averages of active days', () => {
    const averages = getWeekdayAverages(expenses, '2026-09');
    expect(averages).toHaveLength(7);

    // Tuesday (2): active days are Sep 1 (150) and Sep 8 (250). Total = 400, count = 2 -> avg = 200
    expect(averages[2]).toEqual({ weekday: 2, label: 'Tue', average: 200 });

    // Wednesday (3): active day is Sep 2 (300). Total = 300, count = 1 -> avg = 300
    expect(averages[3]).toEqual({ weekday: 3, label: 'Wed', average: 300 });

    // Sunday (0): no expenses -> avg = 0
    expect(averages[0]).toEqual({ weekday: 0, label: 'Sun', average: 0 });
    expect(averages[1]).toEqual({ weekday: 1, label: 'Mon', average: 0 });
    expect(averages[4]).toEqual({ weekday: 4, label: 'Thu', average: 0 });
    expect(averages[5]).toEqual({ weekday: 5, label: 'Fri', average: 0 });
    expect(averages[6]).toEqual({ weekday: 6, label: 'Sat', average: 0 });
  });
});

describe('getCumulativeSpend', () => {
  const expenses: Expense[] = [
    makeExpense('1', 100, 'Food', '2026-09-01T12:00:00.000Z'),
    makeExpense('2', 200, 'Transport', '2026-09-02T12:00:00.000Z'),
  ];

  it('tracks cumulative spend and pace', () => {
    const cumulative = getCumulativeSpend(expenses, '2026-09');
    expect(cumulative).toHaveLength(30);

    // Day 1: cumulative 100, pace (300 / 30) * 1 = 10
    expect(cumulative[0]).toEqual({ day: 1, cumulative: 100, pace: 10 });
    // Day 2: cumulative 300, pace (300 / 30) * 2 = 20
    expect(cumulative[1]).toEqual({ day: 2, cumulative: 300, pace: 20 });
    // Day 30: cumulative 300, pace (300 / 30) * 30 = 300
    expect(cumulative[29]).toEqual({ day: 30, cumulative: 300, pace: 300 });
  });

  it('handles empty month with 0 spend', () => {
    const cumulative = getCumulativeSpend([], '2026-09');
    expect(cumulative).toHaveLength(30);
    expect(cumulative[0]).toEqual({ day: 1, cumulative: 0, pace: 0 });
    expect(cumulative[29]).toEqual({ day: 30, cumulative: 0, pace: 0 });
  });
});

describe('getTopExpenses', () => {
  const expenses: Expense[] = [
    makeExpense('1', 50, 'Food', '2026-09-01T12:00:00.000Z'),
    makeExpense('2', 400, 'Shopping', '2026-09-02T12:00:00.000Z'),
    makeExpense('3', 150, 'Transport', '2026-09-03T12:00:00.000Z'),
    makeExpense('4', 900, 'Bills', '2026-09-04T12:00:00.000Z'),
    makeExpense('5', 300, 'Health', '2026-09-05T12:00:00.000Z'),
    makeExpense('6', 600, 'Other', '2026-09-06T12:00:00.000Z'),
    makeExpense('7', 1000, 'Bills', '2026-08-01T12:00:00.000Z'), // prior month
  ];

  it('filters by month and sorts by amount desc with default limit 5', () => {
    const top = getTopExpenses(expenses, '2026-09');
    expect(top).toHaveLength(5);
    expect(top.map((e) => e.amount)).toEqual([900, 600, 400, 300, 150]);
  });

  it('respects custom limit', () => {
    const top = getTopExpenses(expenses, '2026-09', 3);
    expect(top).toHaveLength(3);
    expect(top.map((e) => e.amount)).toEqual([900, 600, 400]);
  });

  it('does not mutate the original array', () => {
    const clone = [...expenses];
    getTopExpenses(expenses, '2026-09');
    expect(expenses).toEqual(clone);
  });
});

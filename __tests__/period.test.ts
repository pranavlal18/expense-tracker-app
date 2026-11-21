import { filterByPeriod, periodStartDate } from '../lib/period';
import type { Expense } from '../types/expense';

const e = (id: string, date: string, amount: number): Expense => ({
  id, date, amount, category: 'Food', createdAt: date, updatedAt: date,
} as Expense);

const list = [
  e('today', '2026-11-21T12:00:00.000Z', 100),
  e('three', '2026-11-18T12:00:00.000Z', 200),
  e('ten', '2026-11-11T12:00:00.000Z', 300),
  e('prev', '2026-10-31T12:00:00.000Z', 400),
];

describe('periodStartDate', () => {
  test('Daily starts today, Weekly starts six days earlier, Monthly starts on the 1st', () => {
    expect(periodStartDate('Daily', '2026-11-21', '2026-11')).toBe('2026-11-21');
    expect(periodStartDate('Weekly', '2026-11-21', '2026-11')).toBe('2026-11-15');
    expect(periodStartDate('Monthly', '2026-11-21', '2026-11')).toBe('2026-11-01');
  });
});

describe('filterByPeriod', () => {
  test('Daily returns only today', () => {
    expect(filterByPeriod(list, 'Daily', '2026-11-21', '2026-11').map(x => x.id)).toEqual(['today']);
  });

  test('Weekly returns the last seven days including today', () => {
    expect(filterByPeriod(list, 'Weekly', '2026-11-21', '2026-11').map(x => x.id)).toEqual(['today', 'three']);
  });

  test('Monthly returns the whole selected month, newest first', () => {
    expect(filterByPeriod(list, 'Monthly', '2026-11-21', '2026-11').map(x => x.id)).toEqual(['today', 'three', 'ten']);
  });
});

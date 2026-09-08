import { shiftMonth, toMonthKey } from '../lib/month';
import { getMonthlyTotal } from '../lib/expenses';

test('placeholder', () => {
  expect(1 + 1).toBe(2);
});

test('shiftMonth Dec -> Jan year wrap', () => {
  expect(shiftMonth('2025-12', 1)).toBe('2026-01');
});

test('shiftMonth Jan -> Dec year wrap', () => {
  expect(shiftMonth('2026-01', -1)).toBe('2025-12');
});

test('shiftMonth round-trip', () => {
  expect(shiftMonth(shiftMonth('2026-09', 1), -1)).toBe('2026-09');
  expect(shiftMonth('2026-09', 12)).toBe('2027-09');
  expect(shiftMonth('2026-09', -12)).toBe('2025-09');
});

test('IST midnight local month stays (no UTC shift)', () => {
  // Jan 1 local midnight: UTC toISOString would yield prior month in IST (+5:30).
  const localMidnight = new Date(2026, 0, 1, 0, 0, 0);
  expect(toMonthKey(localMidnight)).toBe('2026-01');
  expect(shiftMonth('2026-01', 0)).toBe('2026-01');
});

test('monthly filter uses local month key total', () => {
  const sample = [
    { id: '1', amount: 250, category: 'Food', date: '2026-09-12T10:00:00.000Z', createdAt: '', updatedAt: '' },
    { id: '2', amount: 120, category: 'Transport', date: '2026-09-12T12:00:00.000Z', createdAt: '', updatedAt: '' },
    { id: '3', amount: 890, category: 'Food', date: '2026-08-10T10:00:00.000Z', createdAt: '', updatedAt: '' },
  ] as any;
  expect(getMonthlyTotal(sample, '2026-09')).toBe(370);
  expect(sample.filter((e: any) => e.date.startsWith('2026-09')).length).toBe(2);
});

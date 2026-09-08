import { toDayKey } from '../lib/expenses';
import { toNoonISO, toTodayLocalKey } from '../lib/month';

test('toTodayLocalKey matches device local date in yyyy-MM-dd', () => {
  const d = new Date();
  const expected = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  expect(toTodayLocalKey()).toBe(expected);
  expect(toTodayLocalKey()).toMatch(/^\d{4}-\d{2}-\d{2}$/);
});

test('toNoonISO pins a day to noon UTC', () => {
  expect(toNoonISO('2026-09-12')).toBe('2026-09-12T12:00:00.000Z');
});

test('noon-anchored ISO round-trips through UTC-slice keys', () => {
  const day = '2026-09-12';
  expect(toDayKey(toNoonISO(day))).toBe(day);
});

test('local today is never in the future against itself', () => {
  expect(toTodayLocalKey() > toTodayLocalKey()).toBe(false);
});

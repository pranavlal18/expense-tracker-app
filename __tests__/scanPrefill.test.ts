import { isValidDayKey, parseAddParams } from '../lib/scanPrefill';

const TODAY = '2026-11-17';
const CATEGORIES = ['Food', 'Transport', 'Other'];

test('keeps valid scan params', () => {
  const prefill = parseAddParams(
    { amount: '735', category: 'food', date: '2026-09-12', note: 'SPICE GARDEN', low: 'amount,date' },
    CATEGORIES,
    TODAY,
  );

  expect(prefill.amount).toBe(735);
  expect(prefill.category).toBe('Food');
  expect(prefill.date).toBe('2026-09-12');
  expect(prefill.note).toBe('SPICE GARDEN');
  expect(prefill.highlight).toEqual(['amount', 'date']);
});

test('drops an invalid amount', () => {
  expect(parseAddParams({ amount: 'abc' }, CATEGORIES, TODAY).amount).toBeUndefined();
  expect(parseAddParams({ amount: '0' }, CATEGORIES, TODAY).amount).toBeUndefined();
  expect(parseAddParams({ amount: '-12' }, CATEGORIES, TODAY).amount).toBeUndefined();
  expect(parseAddParams({ amount: '12.345' }, CATEGORIES, TODAY).amount).toBe(12.35);
});

test('rejects future and malformed dates', () => {
  expect(parseAddParams({ date: '2099-01-01' }, CATEGORIES, TODAY).date).toBe(TODAY);
  expect(parseAddParams({ date: '2026-02-31' }, CATEGORIES, TODAY).date).toBe(TODAY);
  expect(parseAddParams({ date: '2026-9-1' }, CATEGORIES, TODAY).date).toBe(TODAY);
  expect(parseAddParams({ date: '2026-09-12' }, CATEGORIES, TODAY).date).toBe('2026-09-12');
});

test('drops a category that is not in the user list', () => {
  expect(parseAddParams({ category: 'Health' }, CATEGORIES, TODAY).category).toBeUndefined();
  expect(parseAddParams({ category: 'food' }, CATEGORIES, TODAY).category).toBe('Food');
});

test('truncates the note to 140 characters', () => {
  const note = parseAddParams({ note: 'x'.repeat(200) }, CATEGORIES, TODAY).note;
  expect(note).toHaveLength(140);
});

test('only highlights low-confidence fields that were actually prefilled', () => {
  const prefill = parseAddParams({ amount: '250', low: 'amount,date,note,bogus' }, CATEGORIES, TODAY);
  expect(prefill.highlight).toEqual(['amount']);
  expect(parseAddParams({}, CATEGORIES, TODAY).highlight).toEqual([]);
});

test('flags a scanned date even when it is today', () => {
  expect(parseAddParams({ date: TODAY, low: 'date' }, CATEGORIES, TODAY).highlight).toEqual(['date']);
});

test('accepts array params from the router', () => {
  const prefill = parseAddParams({ amount: ['99', '100'], category: ['Other'] }, CATEGORIES, TODAY);
  expect(prefill.amount).toBe(99);
  expect(prefill.category).toBe('Other');
});

test('isValidDayKey validates real calendar days', () => {
  expect(isValidDayKey('2026-11-17')).toBe(true);
  expect(isValidDayKey('2024-02-29')).toBe(true);
  expect(isValidDayKey('2026-02-29')).toBe(false);
  expect(isValidDayKey('2026-13-01')).toBe(false);
  expect(isValidDayKey('17-11-2026')).toBe(false);
});

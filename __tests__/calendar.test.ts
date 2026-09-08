import { buildMarkedDates } from '../lib/calendar';

const sample = [
  { id: '1', amount: 250, category: 'Food', date: '2026-09-12T10:00:00.000Z', createdAt: '', updatedAt: '' } as any,
  { id: '2', amount: 120, category: 'Transport', date: '2026-09-12T12:00:00.000Z', createdAt: '', updatedAt: '' } as any,
  { id: '3', amount: 890, category: 'Food', date: '2026-09-10T10:00:00.000Z', createdAt: '', updatedAt: '' } as any,
];

test('marks days with expenses via dot', () => {
  const marked = buildMarkedDates(sample, '2026-09-08');
  expect(marked['2026-09-12'].marked).toBe(true);
  expect(marked['2026-09-12'].dotColor).toBeDefined();
});

test('selected day is marked selected with billing blue', () => {
  const marked = buildMarkedDates(sample, '2026-09-08');
  expect(marked['2026-09-08'].selected).toBe(true);
  expect(marked['2026-09-08'].selectedColor).toBe('#1D4ED8');
});

test('selected day with expenses gets dot and selected', () => {
  const marked = buildMarkedDates(sample, '2026-09-12');
  expect(marked['2026-09-12'].selected).toBe(true);
  expect(marked['2026-09-12'].marked).toBe(true);
});

test('days without expenses are absent unless selected', () => {
  const marked = buildMarkedDates(sample, '2026-09-08');
  expect(marked['2026-09-09']).toBeUndefined();
});

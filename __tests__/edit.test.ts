import { buildEditInitial } from '../lib/editInitial';

test('buildEditInitial maps amount to string and slices date to day', () => {
  const expense = {
    id: 'exp_1',
    amount: 250,
    category: 'Food',
    date: '2026-09-01T12:00:00.000Z',
    note: 'lunch',
    createdAt: '2026-09-01T12:00:00.000Z',
    updatedAt: '2026-09-01T12:00:00.000Z',
  };
  expect(buildEditInitial(expense)).toEqual({
    amount: '250',
    category: 'Food',
    date: '2026-09-01',
    note: 'lunch',
  });
});

test('buildEditInitial defaults missing note to empty string', () => {
  const expense = {
    id: 'exp_2',
    amount: 99.5,
    category: 'Transport',
    date: '2026-08-15T12:00:00.000Z',
    createdAt: '2026-08-15T12:00:00.000Z',
    updatedAt: '2026-08-15T12:00:00.000Z',
  };
  const initial = buildEditInitial(expense);
  expect(initial.amount).toBe('99.5');
  expect(initial.date).toBe('2026-08-15');
  expect(initial.note).toBe('');
});

test('edit route file exists', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const fs = require('fs');
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const path = require('path');
  expect(fs.existsSync(path.join(__dirname, '..', 'app', 'edit', '[id].tsx'))).toBe(true);
});

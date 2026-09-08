import { validateBackup, buildBackup } from '../lib/backup';

const validExpense = {
  id: 'e1',
  amount: 250,
  category: 'Food',
  date: '2026-09-12T10:00:00.000Z',
  createdAt: '2026-09-12T10:00:00.000Z',
  updatedAt: '2026-09-12T10:00:00.000Z',
};

const validLoan = {
  id: 'l1',
  type: 'lent',
  person: 'Asha',
  amount: 500,
  dateGiven: '2026-09-10T10:00:00.000Z',
  status: 'pending',
  createdAt: '2026-09-10T10:00:00.000Z',
};

test('validateBackup accepts valid backup', () => {
  const json = { version: 1, exportedAt: new Date().toISOString(), expenses: [validExpense], loans: [validLoan] };
  const result = validateBackup(json);
  expect(result.expenses).toHaveLength(1);
  expect(result.loans).toHaveLength(1);
});

test('validateBackup throws when expenses not array', () => {
  expect(() => validateBackup({ expenses: 'nope', loans: [] })).toThrow();
});

test('validateBackup throws when loans not array', () => {
  expect(() => validateBackup({ expenses: [], loans: {} })).toThrow();
});

test('validateBackup throws on bad expense amount', () => {
  const bad = { expenses: [{ ...validExpense, amount: -5 }], loans: [] };
  expect(() => validateBackup(bad)).toThrow();
});

test('validateBackup throws on missing required expense strings', () => {
  const bad = { expenses: [{ ...validExpense, category: '' }], loans: [] };
  expect(() => validateBackup(bad)).toThrow();
});

test('validateBackup throws on bad loan amount', () => {
  const bad = { expenses: [], loans: [{ ...validLoan, amount: 0 }] };
  expect(() => validateBackup(bad)).toThrow();
});

test('validateBackup throws on missing loan person', () => {
  const bad = { expenses: [], loans: [{ ...validLoan, person: '' }] };
  expect(() => validateBackup(bad)).toThrow();
});

test('validateBackup throws on non-object input', () => {
  expect(() => validateBackup(null)).toThrow();
  expect(() => validateBackup('string')).toThrow();
});

test('validateBackup defaults categories when absent (backward compatible)', () => {
  const json = { version: 1, exportedAt: new Date().toISOString(), expenses: [validExpense], loans: [validLoan] };
  const result = validateBackup(json);
  expect(result.categories.length).toBeGreaterThan(0);
  expect(result.categories).toContain('Food');
});

test('validateBackup accepts provided categories and throws on invalid', () => {
  const base = { version: 1, exportedAt: new Date().toISOString(), expenses: [], loans: [] };
  expect(validateBackup({ ...base, categories: ['Food', 'Pets'] }).categories).toEqual(['Food', 'Pets']);
  expect(() => validateBackup({ ...base, categories: ['Food', ''] })).toThrow();
  expect(() => validateBackup({ ...base, categories: [] })).toThrow();
});

test('buildBackup includes a copy of categories', () => {
  const cats = ['Food', 'Pets'];
  const out = buildBackup([], [], cats);
  expect(out.categories).toEqual(cats);
  expect(out.categories).not.toBe(cats);
});
test('buildBackup returns version 1 + exportedAt ISO', () => {
  const out = buildBackup([validExpense as any], [validLoan as any]) as any;
  expect(out.version).toBe(1);
  expect(typeof out.exportedAt).toBe('string');
  expect(() => new Date(out.exportedAt).toISOString()).not.toThrow();
  expect(out.expenses).toHaveLength(1);
  expect(out.loans).toHaveLength(1);
});

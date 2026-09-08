import { splitLoans, validateLoanInput } from '../lib/loans';
import type { Loan } from '../types/expense';

function makeLoan(over: Partial<Loan> & { id: string }): Loan {
  return {
    type: 'lent',
    person: 'Test',
    amount: 100,
    dateGiven: '2026-09-01T12:00:00.000Z',
    status: 'pending',
    createdAt: '2026-09-01T12:00:00.000Z',
    ...over,
  } as Loan;
}

test('splitLoans routes borrowed pending to toPay', () => {
  const loans = [makeLoan({ id: 'L1', type: 'borrowed', status: 'pending' })];
  const { toPay, toGet, settled } = splitLoans(loans);
  expect(toPay.map((l) => l.id)).toEqual(['L1']);
  expect(toGet).toEqual([]);
  expect(settled).toEqual([]);
});

test('splitLoans routes lent pending to toGet', () => {
  const loans = [makeLoan({ id: 'L2', type: 'lent', status: 'pending' })];
  const { toPay, toGet, settled } = splitLoans(loans);
  expect(toGet.map((l) => l.id)).toEqual(['L2']);
  expect(toPay).toEqual([]);
  expect(settled).toEqual([]);
});

test('splitLoans routes settled loans to settled', () => {
  const loans = [
    makeLoan({ id: 'L3', type: 'lent', status: 'settled', settledDate: '2026-09-05T00:00:00.000Z' }),
    makeLoan({ id: 'L4', type: 'borrowed', status: 'settled', settledDate: '2026-09-06T00:00:00.000Z' }),
  ];
  const { toPay, toGet, settled } = splitLoans(loans);
  expect(toPay).toEqual([]);
  expect(toGet).toEqual([]);
  expect(settled.map((l) => l.id).sort()).toEqual(['L3', 'L4']);
});

test('splitLoans handles mixed list', () => {
  const loans = [
    makeLoan({ id: 'A', type: 'borrowed', status: 'pending' }),
    makeLoan({ id: 'B', type: 'lent', status: 'pending' }),
    makeLoan({ id: 'C', type: 'borrowed', status: 'settled' }),
  ];
  const { toPay, toGet, settled } = splitLoans(loans);
  expect(toPay.map((l) => l.id)).toEqual(['A']);
  expect(toGet.map((l) => l.id)).toEqual(['B']);
  expect(settled.map((l) => l.id)).toEqual(['C']);
});

function validLoanInput() {
  return { person: 'Ravi', amount: 500, type: 'lent' as const, date: new Date().toISOString(), note: 'lunch loan' };
}

test('valid loan input has no errors', () => {
  expect(validateLoanInput(validLoanInput())).toEqual([]);
});

test('valid loan input without date/note has no errors (defaults today)', () => {
  expect(validateLoanInput({ person: 'Ravi', amount: 500, type: 'borrowed' })).toEqual([]);
});

test('rejects missing person', () => {
  expect(validateLoanInput({ ...validLoanInput(), person: '' }).length).toBeGreaterThan(0);
  expect(validateLoanInput({ ...validLoanInput(), person: '   ' }).length).toBeGreaterThan(0);
});

test('rejects amount <= 0', () => {
  expect(validateLoanInput({ ...validLoanInput(), amount: 0 }).length).toBeGreaterThan(0);
  expect(validateLoanInput({ ...validLoanInput(), amount: -5 }).length).toBeGreaterThan(0);
  expect(validateLoanInput({ ...validLoanInput(), amount: NaN }).length).toBeGreaterThan(0);
});

test('rejects invalid type', () => {
  expect(validateLoanInput({ ...validLoanInput(), type: '' as any }).length).toBeGreaterThan(0);
  expect(validateLoanInput({ ...validLoanInput(), type: 'other' as any }).length).toBeGreaterThan(0);
});

test('rejects note over 140 chars', () => {
  expect(validateLoanInput({ ...validLoanInput(), note: 'x'.repeat(141) }).length).toBeGreaterThan(0);
  expect(validateLoanInput({ ...validLoanInput(), note: 'x'.repeat(140) })).toEqual([]);
});

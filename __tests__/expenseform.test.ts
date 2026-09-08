import { validateExpenseInput } from '../lib/expenseValidation';

function validInput() {
  return {
    amount: 250,
    category: 'Food',
    date: new Date().toISOString(),
    note: 'lunch',
  };
}

test('valid input has no errors', () => {
  expect(validateExpenseInput(validInput())).toEqual([]);
});

test('rejects amount <= 0', () => {
  expect(validateExpenseInput({ ...validInput(), amount: 0 }).length).toBeGreaterThan(0);
  expect(validateExpenseInput({ ...validInput(), amount: -5 }).length).toBeGreaterThan(0);
  expect(validateExpenseInput({ ...validInput(), amount: NaN }).length).toBeGreaterThan(0);
});

test('rejects missing category', () => {
  expect(validateExpenseInput({ ...validInput(), category: '' }).length).toBeGreaterThan(0);
  expect(validateExpenseInput({ ...validInput(), category: '   ' }).length).toBeGreaterThan(0);
});

test('rejects future date', () => {
  const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
  const errors = validateExpenseInput({ ...validInput(), date: tomorrow });
  expect(errors.length).toBeGreaterThan(0);
});

test('rejects note over 140 chars', () => {
  expect(validateExpenseInput({ ...validInput(), note: 'x'.repeat(141) }).length).toBeGreaterThan(0);
  expect(validateExpenseInput({ ...validInput(), note: 'x'.repeat(140) })).toEqual([]);
});

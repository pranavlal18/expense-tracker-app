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
  const future = new Date();
  future.setDate(future.getDate() + 2);
  const errors = validateExpenseInput({ ...validInput(), date: future.toISOString() });
  expect(errors.length).toBeGreaterThan(0);
});

test('rejects note over 140 chars', () => {
  expect(validateExpenseInput({ ...validInput(), note: 'x'.repeat(141) }).length).toBeGreaterThan(0);
  expect(validateExpenseInput({ ...validInput(), note: 'x'.repeat(140) })).toEqual([]);
});

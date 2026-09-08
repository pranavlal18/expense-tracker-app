// __tests__/settle.test.ts
import { buildSettledExpense } from '../context/settleHelper';
test('borrowed settle creates expense in settled month', () => {
  const loan = { id:'L1', type:'borrowed', person:'Ravi', amount:500, dateGiven:'2026-09-01T00:00:00.000Z', status:'pending', createdAt:'' } as any;
  const exp = buildSettledExpense(loan,'2026-09-15T00:00:00.000Z');
  expect(exp.amount).toBe(500);
  expect(exp.category).toBe('Loan Repayment');
  expect(exp.date.startsWith('2026-09-15')).toBe(true);
  expect(exp.linkedLoanId).toBe('L1');
});

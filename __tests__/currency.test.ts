import { formatINR } from '../lib/currency';
test('formats INR en-IN', () => {
  expect(formatINR(4250)).toBe('₹4,250');
  expect(formatINR(100000)).toBe('₹1,00,000');
});

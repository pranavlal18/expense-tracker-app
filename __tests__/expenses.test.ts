import { getMonthlyTotal, groupByCategory, getDayTotal } from '../lib/expenses';
const sample = [
  { id:'1', amount:250, category:'Food', date:'2026-09-12T10:00:00.000Z', createdAt:'', updatedAt:'' } as any,
  { id:'2', amount:120, category:'Transport', date:'2026-09-12T12:00:00.000Z', createdAt:'', updatedAt:'' } as any,
  { id:'3', amount:890, category:'Food', date:'2026-08-10T10:00:00.000Z', createdAt:'', updatedAt:'' } as any,
];
test('monthly total filters by month', () => {
  expect(getMonthlyTotal(sample,'2026-09')).toBe(370);
});
test('group by category sums', () => {
  expect(groupByCategory(sample.filter(e=>e.date.startsWith('2026-09')))).toEqual({ Food:250, Transport:120 });
});
test('day total', () => {
  expect(getDayTotal(sample,'2026-09-12')).toBe(370);
});

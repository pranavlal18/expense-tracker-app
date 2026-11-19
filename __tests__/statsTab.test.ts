import { readFileSync } from 'fs';

describe('Stats Tab Integration', () => {
  const statsSource = readFileSync('app/(tabs)/stats.tsx', 'utf8');

  test('imports and includes all 6 chart components', () => {
    expect(statsSource).toMatch(/import CategoryDonut from/);
    expect(statsSource).toMatch(/import DailyBarChart from/);
    expect(statsSource).toMatch(/import MonthlyTrendChart from/);
    expect(statsSource).toMatch(/import TopExpensesList from/);
    expect(statsSource).toMatch(/import WeekdayChart from/);
    expect(statsSource).toMatch(/import BudgetPaceChart from/);

    expect(statsSource).toMatch(/<CategoryDonut/);
    expect(statsSource).toMatch(/<DailyBarChart/);
    expect(statsSource).toMatch(/<MonthlyTrendChart/);
    expect(statsSource).toMatch(/<TopExpensesList/);
    expect(statsSource).toMatch(/<WeekdayChart/);
    expect(statsSource).toMatch(/<BudgetPaceChart/);
  });

  test('preserves MonthPicker and summary statistics card', () => {
    expect(statsSource).toMatch(/<MonthPicker/);
    expect(statsSource).toMatch(/Bills:/);
    expect(statsSource).toMatch(/Avg\/day:/);
  });

  test('preserves Bill Backup export and import functionality', () => {
    expect(statsSource).toMatch(/handleExport/);
    expect(statsSource).toMatch(/handleImport/);
    expect(statsSource).toMatch(/Bill Backup/);
  });

  test('computes memoized datasets for all charts', () => {
    expect(statsSource).toMatch(/dailyTotals/);
    expect(statsSource).toMatch(/trailingMonths/);
    expect(statsSource).toMatch(/monthlyTotals/);
    expect(statsSource).toMatch(/topExpenses/);
    expect(statsSource).toMatch(/weekdayData/);
    expect(statsSource).toMatch(/paceData/);
  });
});

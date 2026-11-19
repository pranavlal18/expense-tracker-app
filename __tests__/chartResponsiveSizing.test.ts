import { readFileSync } from 'fs';
import { getCumulativeSpend, getDailyTotals } from '../lib/chartHelpers';
import type { Expense } from '../types/expense';

describe('Analytics Charts - Responsive Layout & Overflow Audit', () => {
  const statsSrc = readFileSync('app/(tabs)/stats.tsx', 'utf8');
  const dailySrc = readFileSync('components/charts/DailyBarChart.tsx', 'utf8');
  const monthlySrc = readFileSync('components/charts/MonthlyTrendChart.tsx', 'utf8');
  const weekdaySrc = readFileSync('components/charts/WeekdayChart.tsx', 'utf8');
  const paceSrc = readFileSync('components/charts/BudgetPaceChart.tsx', 'utf8');
  const donutSrc = readFileSync('components/charts/CategoryDonut.tsx', 'utf8');
  const topSrc = readFileSync('components/charts/TopExpensesList.tsx', 'utf8');

  describe('Parent layout in stats.tsx', () => {
    test('measures available card inner content width via onLayout and window dimensions', () => {
      expect(statsSrc).toMatch(/useWindowDimensions/);
      expect(statsSrc).toMatch(/handleCardLayout/);
      expect(statsSrc).toMatch(/cardContentWidth/);
    });

    test('passes responsive cardWidth to all relevant charts', () => {
      expect(statsSrc).toMatch(/<CategoryDonut[\s\S]*?cardWidth=\{cardContentWidth\}/);
      expect(statsSrc).toMatch(/<DailyBarChart[\s\S]*?cardWidth=\{cardContentWidth\}/);
      expect(statsSrc).toMatch(/<MonthlyTrendChart[\s\S]*?cardWidth=\{cardContentWidth\}/);
      expect(statsSrc).toMatch(/<WeekdayChart[\s\S]*?cardWidth=\{cardContentWidth\}/);
      expect(statsSrc).toMatch(/<BudgetPaceChart[\s\S]*?cardWidth=\{cardContentWidth\}/);
    });
  });

  describe('DailyBarChart responsive sizing', () => {
    test('calculates plotWidth and sets rulesLength and width to keep axes inside card', () => {
      expect(dailySrc).toMatch(/cardWidth\?: number/);
      expect(dailySrc).toMatch(/plotWidth\s*=\s*Math\.max/);
      expect(dailySrc).toMatch(/width=\{plotWidth\}/);
      expect(dailySrc).toMatch(/rulesLength=\{plotWidth\}/);
      expect(dailySrc).toMatch(/disableScroll/);
    });

    test('dynamically dimensions barWidth and spacing from slotWidth', () => {
      expect(dailySrc).toMatch(/slotWidth/);
      expect(dailySrc).toMatch(/barWidth=\{barWidth\}/);
      expect(dailySrc).toMatch(/spacing=\{spacing\}/);
    });
  });

  describe('MonthlyTrendChart responsive sizing', () => {
    test('calculates plotWidth, distributes 6 points evenly and sets rulesLength', () => {
      expect(monthlySrc).toMatch(/cardWidth\?: number/);
      expect(monthlySrc).toMatch(/plotWidth\s*=\s*Math\.max/);
      expect(monthlySrc).toMatch(/width=\{plotWidth\}/);
      expect(monthlySrc).toMatch(/rulesLength=\{plotWidth\}/);
      expect(monthlySrc).toMatch(/spacing=\{spacing\}/);
      expect(monthlySrc).toMatch(/disableScroll/);
    });
  });

  describe('WeekdayChart responsive sizing', () => {
    test('fits 7 weekday bars strictly inside responsive plotWidth', () => {
      expect(weekdaySrc).toMatch(/cardWidth\?: number/);
      expect(weekdaySrc).toMatch(/plotWidth\s*=\s*Math\.max/);
      expect(weekdaySrc).toMatch(/width=\{plotWidth\}/);
      expect(weekdaySrc).toMatch(/rulesLength=\{plotWidth\}/);
      expect(weekdaySrc).toMatch(/barWidth=\{barWidth\}/);
      expect(weekdaySrc).toMatch(/spacing=\{spacing\}/);
      expect(weekdaySrc).toMatch(/disableScroll/);
    });
  });

  describe('BudgetPaceChart responsive sizing & curve investigation', () => {
    test('locks plotWidth and rulesLength inside card boundaries', () => {
      expect(paceSrc).toMatch(/cardWidth\?: number/);
      expect(paceSrc).toMatch(/plotWidth\s*=\s*Math\.max/);
      expect(paceSrc).toMatch(/width=\{plotWidth\}/);
      expect(paceSrc).toMatch(/rulesLength=\{plotWidth\}/);
      expect(paceSrc).toMatch(/spacing=\{spacing\}/);
      expect(paceSrc).toMatch(/disableScroll/);
    });

    test('prevents secondary line area bleed by explicitly disabling areaChart2', () => {
      expect(paceSrc).toMatch(/areaChart2=\{false\}/);
      expect(paceSrc).toMatch(/startOpacity2=\{0\}/);
      expect(paceSrc).toMatch(/endOpacity2=\{0\}/);
    });

    test('renders even pace benchmark line with matching dashed configuration', () => {
      expect(paceSrc).toMatch(/strokeDashArray2=\{.*4.*4.*\}/);
    });
  });

  describe('CategoryDonut & TopExpensesList responsive structure', () => {
    test('CategoryDonut scales radius according to cardWidth', () => {
      expect(donutSrc).toMatch(/cardWidth\?: number/);
      expect(donutSrc).toMatch(/radius\s*=/);
      expect(donutSrc).toMatch(/innerRadius\s*=/);
    });

    test('TopExpensesList enforces flex layout with tail truncation', () => {
      expect(topSrc).toMatch(/numberOfLines=\{1\}/);
      expect(topSrc).toMatch(/ellipsizeMode="tail"/);
    });
  });

  describe('Budget Pace Data Integrity (getCumulativeSpend)', () => {
    const mockExpenses: Expense[] = [
      {
        id: '1',
        amount: 500,
        category: 'Food',
        date: '2026-11-02T12:00:00.000Z',
        createdAt: '2026-11-02T12:00:00.000Z',
        updatedAt: '2026-11-02T12:00:00.000Z',
      },
      {
        id: '2',
        amount: 1500,
        category: 'Shopping',
        date: '2026-11-15T12:00:00.000Z',
        createdAt: '2026-11-15T12:00:00.000Z',
        updatedAt: '2026-11-15T12:00:00.000Z',
      },
    ];

    test('data points are strictly ordered from day 1 to daysInMonth', () => {
      const pace = getCumulativeSpend(mockExpenses, '2026-11');
      expect(pace).toHaveLength(30);
      pace.forEach((item, idx) => {
        expect(item.day).toBe(idx + 1);
      });
    });

    test('each daily total is accumulated exactly once with flat plateaus on zero-spend days', () => {
      const pace = getCumulativeSpend(mockExpenses, '2026-11');
      // Day 1: 0
      expect(pace[0].cumulative).toBe(0);
      // Day 2..14: 500 (plateau)
      for (let d = 2; d <= 14; d++) {
        expect(pace[d - 1].cumulative).toBe(500);
      }
      // Day 15..30: 2000 (plateau after day 15 spend of 1500)
      for (let d = 15; d <= 30; d++) {
        expect(pace[d - 1].cumulative).toBe(2000);
      }
    });

    test('even-pace line shares exact coordinates and terminates at month total', () => {
      const pace = getCumulativeSpend(mockExpenses, '2026-11');
      const monthTotal = 2000;
      const expectedDay1Pace = (monthTotal / 30) * 1;
      const expectedEndPace = (monthTotal / 30) * 30;

      expect(pace[0].pace).toBeCloseTo(expectedDay1Pace, 4);
      expect(pace[29].pace).toBeCloseTo(expectedEndPace, 4);
      expect(pace[29].pace).toBeCloseTo(2000, 4);
    });
  });
});

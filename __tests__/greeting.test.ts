import { greetingForHour } from '../lib/greeting';

describe('greetingForHour', () => {
  test('returns Good Morning before noon', () => {
    expect(greetingForHour(0)).toBe('Good Morning');
    expect(greetingForHour(8)).toBe('Good Morning');
    expect(greetingForHour(11)).toBe('Good Morning');
  });

  test('returns Good Afternoon from noon until five', () => {
    expect(greetingForHour(12)).toBe('Good Afternoon');
    expect(greetingForHour(16)).toBe('Good Afternoon');
  });

  test('returns Good Evening from five onwards', () => {
    expect(greetingForHour(17)).toBe('Good Evening');
    expect(greetingForHour(23)).toBe('Good Evening');
  });
});

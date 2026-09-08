import { dayInputFromISO, toTodayLocalKey } from '../lib/month';

test('dayInputFromISO slices a stored ISO to its calendar day', () => {
  expect(dayInputFromISO('2026-09-01T12:00:00.000Z')).toBe('2026-09-01');
  expect(dayInputFromISO('2026-08-15T12:00:00.000Z')).toBe('2026-08-15');
});

test('dayInputFromISO falls back to local today for missing or bad input', () => {
  expect(dayInputFromISO(undefined)).toBe(toTodayLocalKey());
  expect(dayInputFromISO('not-a-date')).toBe(toTodayLocalKey());
  expect(dayInputFromISO('')).toBe(toTodayLocalKey());
});

test('edit route file exists', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const fs = require('fs');
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const path = require('path');
  expect(fs.existsSync(path.join(__dirname, '..', 'app', 'edit', '[id].tsx'))).toBe(true);
});

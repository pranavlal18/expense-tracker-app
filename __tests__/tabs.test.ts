// __tests__/tabs.test.ts
import { readFileSync, existsSync } from 'fs';
test('five tabs exist', () => {
  const layout = readFileSync('app/(tabs)/_layout.tsx','utf8');
  expect(layout).toMatch(/index/);
  expect(layout).toMatch(/calendar/);
  expect(layout).toMatch(/loans/);
  expect(layout).toMatch(/stats/);
  expect(layout).toMatch(/add/);
});

// __tests__/tabs.test.ts
import { readFileSync, existsSync } from 'fs';
test('five tabs exist', () => {
  const layout = readFileSync('app/(tabs)/_layout.tsx','utf8');
  expect(layout).toMatch(/index/);
  expect(layout).toMatch(/calendar/);
  expect(layout).toMatch(/dues/);
  expect(layout).not.toMatch(/loans/);
  expect(layout).toMatch(/stats/);
  expect(layout).toMatch(/add/);
  expect(layout).toMatch(/tabBarIcon/);
  expect(layout).toMatch(/#10B8A0/);
  expect(layout).toMatch(/useNativeDriver/);
  expect(layout).toMatch(/Animated/);
  expect(layout).toMatch(/numberOfLines/);
});

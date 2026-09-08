import { DEFAULT_CATEGORIES, addCategoryToList, isCategoryList, MAX_CATEGORY_LENGTH } from '../lib/categories';

test('addCategoryToList appends a trimmed new category', () => {
  const { list, added } = addCategoryToList([...DEFAULT_CATEGORIES], '  Pets  ');
  expect(added).toBe(true);
  expect(list).toContain('Pets');
  expect(list).toHaveLength(DEFAULT_CATEGORIES.length + 1);
});

test('addCategoryToList rejects duplicates case-insensitively without mutating', () => {
  const base = [...DEFAULT_CATEGORIES];
  const { list, added } = addCategoryToList(base, 'food');
  expect(added).toBe(false);
  expect(list).toBe(base);
});

test('addCategoryToList rejects empty and overlong names', () => {
  expect(addCategoryToList([...DEFAULT_CATEGORIES], '   ').added).toBe(false);
  expect(addCategoryToList([...DEFAULT_CATEGORIES], 'x'.repeat(MAX_CATEGORY_LENGTH + 1)).added).toBe(false);
  expect(addCategoryToList([...DEFAULT_CATEGORIES], 'x'.repeat(MAX_CATEGORY_LENGTH)).added).toBe(true);
});

test('isCategoryList validates string lists', () => {
  expect(isCategoryList(['Food', 'Pets'])).toBe(true);
  expect(isCategoryList(['Food', ''])).toBe(false);
  expect(isCategoryList(['Food', 42])).toBe(false);
  expect(isCategoryList('Food')).toBe(false);
  expect(isCategoryList(undefined)).toBe(false);
});

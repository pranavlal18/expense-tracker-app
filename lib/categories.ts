export const DEFAULT_CATEGORIES = ['Food','Transport','Shopping','Bills','Health','Entertainment','Loan Repayment','Other'];

export const MAX_CATEGORY_LENGTH = 30;

/** Pure helper: returns a new list with `name` appended, or the unchanged list when invalid/duplicate. */
export function addCategoryToList(list: string[], name: string): { list: string[]; added: boolean } {
  const trimmed = name.trim();
  if (!trimmed || trimmed.length > MAX_CATEGORY_LENGTH) return { list, added: false };
  if (list.some((c) => c.toLowerCase() === trimmed.toLowerCase())) return { list, added: false };
  return { list: [...list, trimmed], added: true };
}

export function isCategoryList(v: unknown): v is string[] {
  return Array.isArray(v) && v.every((x) => typeof x === 'string' && (x as string).trim().length > 0);
}

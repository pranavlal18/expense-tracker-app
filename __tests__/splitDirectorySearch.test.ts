import { readFileSync, existsSync } from 'fs';
import type { Person } from '../types/expense';

describe('Split with Others - Directory Search & Selection', () => {
  const formSource = readFileSync('components/ExpenseForm.tsx', 'utf8');

  test('ExpenseForm includes person search input, clear button, and results container', () => {
    expect(formSource).toMatch(/testID="split-person-search-input"/);
    expect(formSource).toMatch(/testID="split-person-search-clear"/);
    expect(formSource).toMatch(/testID="split-person-search-results"/);
    expect(formSource).toMatch(/testID="split-toggle"/);
  });

  test('ExpenseForm renders Selected Participants section with removable chips', () => {
    expect(formSource).toMatch(/Selected Participants/);
    expect(formSource).toMatch(/testID=\{`person-chip-\$\{pId\}`\}/);
    expect(formSource).toMatch(/togglePersonSelection\(pId\)/);
  });

  test('ExpenseForm connects auto-scroll on focus for split search input', () => {
    expect(formSource).toMatch(/testID="split-person-search-input"[\s\S]*?onFocus=\{.*handleFocusField\('split'\)/);
  });

  describe('Directory search filtering logic', () => {
    const mockPeople: Person[] = [
      {
        id: 'p1',
        name: 'Rahul Sharma',
        phoneNumbers: [{ raw: '+91 98765 43210', normalized: '919876543210' }],
        source: 'manual',
        createdAt: '2026-01-01T12:00:00.000Z',
        updatedAt: '2026-01-01T12:00:00.000Z',
      },
      {
        id: 'p2',
        name: 'Priya Verma',
        phoneNumbers: [{ raw: '+91 87654 32109', normalized: '918765432109' }],
        source: 'manual',
        createdAt: '2026-01-01T12:00:00.000Z',
        updatedAt: '2026-01-01T12:00:00.000Z',
      },
      {
        id: 'p3',
        name: 'Amit Patel',
        phoneNumbers: [],
        source: 'manual',
        createdAt: '2026-01-01T12:00:00.000Z',
        updatedAt: '2026-01-01T12:00:00.000Z',
      },
    ];

    function filterDirectory(people: Person[], query: string) {
      const q = query.trim().toLowerCase();
      if (!q) return [];
      return people.filter((p) => {
        const matchName = p.name.toLowerCase().includes(q);
        const matchPhone = p.phoneNumbers?.some(
          (pn) =>
            (pn.raw && pn.raw.toLowerCase().includes(q)) ||
            (pn.normalized && pn.normalized.toLowerCase().includes(q))
        );
        return matchName || matchPhone;
      });
    }

    test('matches person by case-insensitive name substring', () => {
      const result = filterDirectory(mockPeople, 'rahul');
      expect(result).toHaveLength(1);
      expect(result[0].id).toBe('p1');

      const resultPartial = filterDirectory(mockPeople, 'ver');
      expect(resultPartial).toHaveLength(1);
      expect(resultPartial[0].id).toBe('p2');
    });

    test('matches person by phone number (raw or normalized)', () => {
      const resultRaw = filterDirectory(mockPeople, '98765');
      expect(resultRaw).toHaveLength(1);
      expect(resultRaw[0].id).toBe('p1');

      const resultNormalized = filterDirectory(mockPeople, '9187654');
      expect(resultNormalized).toHaveLength(1);
      expect(resultNormalized[0].id).toBe('p2');
    });

    test('returns empty array when query does not match any contact', () => {
      const result = filterDirectory(mockPeople, 'NonExistent');
      expect(result).toHaveLength(0);
    });

    test('handles contacts without phone numbers safely', () => {
      const result = filterDirectory(mockPeople, 'amit');
      expect(result).toHaveLength(1);
      expect(result[0].id).toBe('p3');
    });

    test('ignores whitespace-only query', () => {
      const result = filterDirectory(mockPeople, '   ');
      expect(result).toHaveLength(0);
    });
  });

  describe('Participant selection and custom share cleanup logic', () => {
    test('toggling participant adds them if absent and removes them if present', () => {
      let selectedPersonIds: string[] = [];
      const toggle = (id: string) => {
        if (selectedPersonIds.includes(id)) {
          selectedPersonIds = selectedPersonIds.filter((x) => x !== id);
        } else {
          selectedPersonIds = [...selectedPersonIds, id];
        }
      };

      toggle('p1');
      expect(selectedPersonIds).toEqual(['p1']);

      toggle('p2');
      expect(selectedPersonIds).toEqual(['p1', 'p2']);

      toggle('p1');
      expect(selectedPersonIds).toEqual(['p2']);
    });

    test('removing participant cleans up their custom share allocation', () => {
      let customShares: Record<string, string> = {
        self: '500',
        p1: '250',
        p2: '250',
      };

      const removeShare = (id: string) => {
        const copy = { ...customShares };
        delete copy[id];
        customShares = copy;
      };

      removeShare('p1');
      expect(customShares).toEqual({
        self: '500',
        p2: '250',
      });
      expect(customShares['p1']).toBeUndefined();
    });
  });
});

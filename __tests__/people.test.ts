import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  addPerson,
  findPersonById,
  findPersonByNormalizedPhone,
  loadPeople,
  savePeople,
  getPeople,
  archivePerson,
  normalizePhone,
  calculatePersonShare,
  splitEqualAmount,
  splitCustomAmount,
  validateSplit,
  splitSummary,
} from '../lib/people';
import type { Person } from '../types/expense';

// Mock AsyncStorage for testing
const mockStorage: Record<string, string> = {};
const realSetItem = AsyncStorage.setItem;
const realGetItem = AsyncStorage.getItem;

beforeEach(async () => {
  Object.keys(mockStorage).forEach(key => delete mockStorage[key]);
  // @ts-ignore
  AsyncStorage.setItem = async (key: string, value: string) => { mockStorage[key] = value; };
  // @ts-ignore
  AsyncStorage.getItem = async (key: string) => Promise.resolve(mockStorage[key] || null);
});

afterEach(async () => {
  // @ts-ignore
  AsyncStorage.setItem = realSetItem;
  // @ts-ignore
  AsyncStorage.getItem = realGetItem;
});

describe('People Registry - Phone Normalization', () => {
  beforeEach(() => {
    mockStorage['@expense-tracker:people-v1'] = JSON.stringify([]);
    mockStorage['@expense-tracker:people-v1:backup-v1'] = JSON.stringify([]);
  });

  test('normalizes four Indian phone formats to same canonical E.164', () => {
    const r1 = normalizePhone('9178283289');
    expect(r1.normalized).toBe('919178283289');
    expect(r1.valid).toBe(true);

    const r2 = normalizePhone('+91 9178283289');
    expect(r2.normalized).toBe('919178283289');
    expect(r2.valid).toBe(true);

    const r3 = normalizePhone('919178283289');
    expect(r3.normalized).toBe('919178283289');
    expect(r3.valid).toBe(true);

    const r4 = normalizePhone('09178283289');
    expect(r4.normalized).toBe('919178283289');
    expect(r4.valid).toBe(true);
  });

  test('rejects invalid/incomplete numbers', () => {
    const r5 = normalizePhone('123');
    expect(r5.valid).toBe(false);

    const r6 = normalizePhone('');
    expect(r6.valid).toBe(false);
  });

  test('stores canonical normalized numbers, not original input', async () => {
    // Add person with original (unnormalized) phone
    const result = await addPerson('Alice', [
      { raw: '9178283289', label: 'mobile' },
    ]);

    // The person should store the normalized number, not the raw input
    const people = await loadPeople();
    const alice = people.find(p => p.name === 'Alice');
    expect(alice).toBeTruthy();
    // Should store normalized E.164 format, not original '9178283289'
    expect(alice?.phoneNumbers[0].normalized).toBe('919178283289');
    // Raw input should be preserved alongside normalized
    expect(alice?.phoneNumbers[0].raw).toBe('9178283289');
  });

  test('rejects invalid numbers from being stored', async () => {
    const result = await addPerson('Alice', [
      { raw: '123', label: 'mobile' },
    ]);

    const people = await loadPeople();
    const alice = people.find(p => p.name === 'Alice');
    // Invalid numbers should not be stored (empty array since normalization returns valid:false)
    expect(alice?.phoneNumbers.length).toBe(0);
  });
});

describe('People Registry - Duplicate Handling', () => {
  beforeEach(() => {
    mockStorage['@expense-tracker:people-v1'] = JSON.stringify([]);
    mockStorage['@expense-tracker:people-v1:backup-v1'] = JSON.stringify([]);
  });

  test('returns structured duplicate result without auto-renaming', async () => {
    // Add first person with normalized phone
    const result1 = await addPerson('Alice', [{ raw: '9178283289', label: 'mobile' }]);
    expect(result1.alreadyExists).toBe(false);
    expect(result1.person).toBeTruthy();
    expect(result1.person?.name).toBe('Alice');

    // Try adding duplicate by phone - should return structured result
    const result2 = await addPerson('Bob', [{ raw: '+91 9178283289', label: 'mobile' }]);
    expect(result2.alreadyExists).toBe(true);
    expect(result2.duplicate).toBeTruthy();
    expect(result2.duplicate?.existing.id).toBe(result1.person?.id);
    expect(result2.duplicate?.matchedPhones).toContain(result1.person?.id!);
    // UI can decide whether to reuse the existing person - do not auto-select
    expect(result2.person).toBeNull();
  });

  test('preserves existing IDs, names and ledger history on duplicate', async () => {
    // Add person with phone
    await addPerson('Alice', [{ raw: '9178283289', label: 'mobile' }]);

    // Duplicate check should not modify the existing person
    const result = await addPerson('New Name', [{ raw: '+91 9178283289', label: 'mobile' }]);
    expect(result.duplicate).toBeTruthy();
    // The existing person should keep their original data
    const people = await loadPeople();
    const existing = people.find(p => p.id === result.duplicate?.existing.id);
    expect(existing?.name).toBe('Alice'); // Name preserved
    expect(existing?.phoneNumbers.length).toBe(1); // History preserved
  });

  test('allows UI to decide whether to reuse existing person', async () => {
    await addPerson('Alice', [{ raw: '9178283289', label: 'mobile' }]);
    const result = await addPerson('Bob', [{ raw: '+91 9178283289', label: 'mobile' }]);

    // UI should be able to:
    // 1. Reuse existing person (update name, keep history)
    // 2. Create new person with different phone
    // 3. Reject the duplicate

    expect(result.alreadyExists).toBe(true);
    expect(result.person).toBeNull();
  });

  test('returns ALL matching people when multiple numbers match different existing people', async () => {
    // Add two people with different phones
    await addPerson('Alice', [{ raw: '9178283289', label: 'mobile' }]);
    await addPerson('Bob', [{ raw: '9187654321', label: 'work' }]);

    // Add contact with two numbers, each matching a different person
    const result = await addPerson('New', [
      { raw: '9178283289', label: 'mobile' },
      { raw: '9187654321', label: 'work' },
    ]);

    expect(result.alreadyExists).toBe(true);
    // Should have multiple matched phones
    expect(result.duplicate?.matchedPhones.length).toBe(2);
    // Should have both matching people
    expect(result.duplicate?.allMatches?.length).toBe(2);
    // First match should be Alice (first one found)
    expect(result.duplicate?.existing.id).toBe(result.duplicate?.allMatches?.[0]?.id);
  });
});

describe('People Registry - Concurrent Storage', () => {
  beforeEach(() => {
    mockStorage['@expense-tracker:people-v1'] = JSON.stringify([]);
    mockStorage['@expense-tracker:people-v1:backup-v1'] = JSON.stringify([]);
  });

  test('multiple additions preserve all data without loss', async () => {
    // Add person from first operation
    await addPerson('Alice', [{ raw: '9178283289', normalized: '919178283289', label: 'mobile' }]);

    // Second operation should see Alice and either update or create new
    await addPerson('Bob', [{ raw: '+91 9876543210', normalized: '919876543210', label: 'mobile' }]);

    const people = await loadPeople();
    expect(people.length).toBe(2);
    // Both people should exist without data loss
    const names = people.map(p => p.name).sort();
    expect(names).toContain('Alice');
    expect(names).toContain('Bob');
  });

  test('Promise.all concurrent additions with duplicate handling', async () => {
    // Simulate concurrent additions - Alice and Charlie share the same phone number
    // Bob has a valid 10-digit Indian phone number
    // Should result in 2 people (Alice and Bob), with Charlie handled as duplicate
    const results = await Promise.all([
      addPerson('Alice', [{ raw: '9178283289', label: 'mobile' }]),
      addPerson('Bob', [{ raw: '+91 9876543210', label: 'mobile' }]),
      addPerson('Charlie', [{ raw: '9178283289', label: 'mobile' }]), // Duplicate of Alice
    ]);

    // With serialized mutations, should end up with 2 people (Alice and Bob)
    // Charlie's addition is handled as duplicate since phone matches Alice
    const people = await loadPeople();
    expect(people.length).toBe(2); // Alice and Bob only
    // Alice should exist
    const alice = people.find(p => p.name === 'Alice');
    expect(alice).toBeTruthy();
    // Bob should exist
    const bob = people.find(p => p.name === 'Bob');
    expect(bob).toBeTruthy();
    // Charlie should not be a separate person (duplicate phone with Alice)
    const charlie = people.find(p => p.name === 'Charlie');
    expect(charlie).toBeFalsy();
    // The duplicate results should show Charlie matched Alice
    const lastResult = results[results.length - 1];
    expect(lastResult.alreadyExists).toBe(true);
    expect(lastResult.duplicate).toBeTruthy();
  });

  test('mutation queue recovers after a rejected operation', async () => {
    // Empty name throws Error('Person name is required')
    await expect(addPerson('')).rejects.toThrow('Person name is required');

    // Subsequent addition must succeed, queue must not stay permanently rejected
    const result = await addPerson('Alice', [{ raw: '9876543210', label: 'mobile' }]);
    expect(result.person?.name).toBe('Alice');
    const people = await loadPeople();
    expect(people.some((p) => p.name === 'Alice')).toBe(true);
  });

  test('concurrent addPerson and archivePerson share the same mutation serialization', async () => {
    const add1 = await addPerson('Alice', [{ raw: '9876543210', label: 'mobile' }]);
    const aliceId = add1.person!.id;

    // Run addPerson('Bob') and archivePerson(aliceId) concurrently
    await Promise.all([
      addPerson('Bob', [{ raw: '9123456789', label: 'mobile' }]),
      archivePerson(aliceId),
    ]);

    const people = await loadPeople();
    const alice = people.find((p) => p.id === aliceId);
    const bob = people.find((p) => p.name === 'Bob');

    expect(alice).toBeTruthy();
    expect(alice?.isArchived).toBe(true);
    expect(bob).toBeTruthy();
    expect(people.length).toBe(2);
  });
});

describe('People Registry - Data Validation and Recovery', () => {
  beforeEach(() => {
    mockStorage['@expense-tracker:people-v1'] = JSON.stringify([]);
    mockStorage['@expense-tracker:people-v1:backup-v1'] = JSON.stringify([]);
  });

  test('validates nested phone number records on load', async () => {
    mockStorage['@expense-tracker:people-v1'] = JSON.stringify([
      {
        id: 'p1',
        name: 'Test',
        phoneNumbers: [{ raw: '9178283289', normalized: '919178283289', label: 'mobile' }],
        source: 'manual' as const,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      } as Person
    ]);

    const people = await loadPeople();
    expect(people.length).toBe(1);
    expect(people[0].phoneNumbers[0].normalized).toBe('919178283289');
  });

  test('recovers from missing primary storage via backup', async () => {
    // Set backup data first
    mockStorage['@expense-tracker:people-v1:backup-v1'] = JSON.stringify([
      {
        id: 'p1',
        name: 'Recovered',
        phoneNumbers: [{ raw: '9178283289', normalized: '919178283289' }],
        source: 'manual' as const,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      } as Person
    ]);

    // Clear primary - set to null/empty
    mockStorage['@expense-tracker:people-v1'] = '';

    const people = await loadPeople();
    // Should recover from backup
    expect(people.length).toBe(1);
    expect(people[0].name).toBe('Recovered');
  });

  test('valid empty primary registry is accepted, does not restore backup', async () => {
    // Primary is valid empty array - user intentionally cleared it
    mockStorage['@expense-tracker:people-v1'] = JSON.stringify([]);
    // Backup has old data
    mockStorage['@expense-tracker:people-v1:backup-v1'] = JSON.stringify([
      {
        id: 'p1',
        name: 'Old Person',
        phoneNumbers: [{ raw: '9178283289', normalized: '919178283289' }],
        source: 'manual' as const,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      } as Person
    ]);

    const people = await loadPeople();
    // Valid empty primary must be accepted - should NOT restore stale backup
    expect(people.length).toBe(0);
  });

  test('recovers from corrupted primary via valid backup', async () => {
    // Corrupted primary JSON
    mockStorage['@expense-tracker:people-v1'] = 'not valid json{{{';

    // Backup exists and is valid
    mockStorage['@expense-tracker:people-v1:backup-v1'] = JSON.stringify([
      {
        id: 'p1',
        name: 'Backup Person',
        phoneNumbers: [{ raw: '9178283289', normalized: '919178283289' }],
        source: 'manual' as const,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      } as Person
    ]);

    // Corrupted primary + valid backup should recover successfully
    const people = await loadPeople();
    expect(people.length).toBe(1);
    expect(people[0].name).toBe('Backup Person');
  });

  test('reports unrecoverable storage when both primary and backup are corrupted', async () => {
    // Primary is corrupted
    mockStorage['@expense-tracker:people-v1'] = 'not valid json';
    // Backup is also corrupted
    mockStorage['@expense-tracker:people-v1:backup-v1'] = 'also not valid';

    // Corrupted primary + corrupted backup - should throw, not silently return empty
    await expect(loadPeople()).rejects.toThrow('Primary storage missing/corrupted and backup is unreadable');
  });

  test('backup recovery repopulates primary storage', async () => {
    // Set backup data
    mockStorage['@expense-tracker:people-v1:backup-v1'] = JSON.stringify([
      {
        id: 'p1',
        name: 'Recovered',
        phoneNumbers: [{ raw: '9178283289', normalized: '919178283289' }],
        source: 'manual' as const,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      } as Person
    ]);

    // Clear primary
    mockStorage['@expense-tracker:people-v1'] = '';

    const people = await loadPeople();
    // Should recover from backup AND repopulate primary
    expect(people.length).toBe(1);
    // Verify primary was repopulated
    const primaryRaw = mockStorage['@expense-tracker:people-v1'];
    expect(primaryRaw).toBeTruthy();
    const parsed = JSON.parse(primaryRaw!);
    expect(parsed.length).toBe(1);
    expect(parsed[0].name).toBe('Recovered');
  });

  test('throws explicit recovery error when primary is corrupted and backup is missing', async () => {
    mockStorage['@expense-tracker:people-v1'] = 'not valid json';
    delete mockStorage['@expense-tracker:people-v1:backup-v1'];

    await expect(loadPeople()).rejects.toThrow('Primary storage is corrupted and backup is missing');
  });

  test('does not swallow AsyncStorage backup read errors', async () => {
    mockStorage['@expense-tracker:people-v1'] = ''; // primary missing
    AsyncStorage.getItem = jest.fn((key: string) => {
      if (key === '@expense-tracker:people-v1:backup-v1') {
        return Promise.reject(new Error('AsyncStorage disk failure'));
      }
      return Promise.resolve(mockStorage[key] || null);
    });

    await expect(loadPeople()).rejects.toThrow('AsyncStorage disk failure');
  });
});

describe('Split Calculation - validateSplit', () => {
  test('valid split with unique participant IDs', () => {
    const result = validateSplit(100, [
      { personId: 'p1', shareRupees: 50 },
      { personId: 'p2', shareRupees: 50 },
    ]);
    expect(result.valid).toBe(true);
  });

  test('rejects negative individual share amounts even if sum matches total', () => {
    const result = validateSplit(100, [
      { personId: 'p1', shareRupees: -50 },
      { personId: 'p2', shareRupees: 150 },
    ]);
    expect(result.valid).toBe(false);
    expect(result.message).toContain('Invalid share amount');
  });

  test('rejects NaN and Infinity share amounts before total check', () => {
    const r1 = validateSplit(100, [
      { personId: 'p1', shareRupees: NaN },
      { personId: 'p2', shareRupees: 100 },
    ]);
    expect(r1.valid).toBe(false);
    expect(r1.message).toContain('Invalid share amount');

    const r2 = validateSplit(100, [
      { personId: 'p1', shareRupees: Infinity },
      { personId: 'p2', shareRupees: 100 },
    ]);
    expect(r2.valid).toBe(false);
    expect(r2.message).toContain('Invalid share amount');
  });

  test('rejects negative or non-finite total', () => {
    const r1 = validateSplit(-100, [{ personId: 'p1', shareRupees: -100 }]);
    expect(r1.valid).toBe(false);
    const r2 = validateSplit(NaN, [{ personId: 'p1', shareRupees: 50 }]);
    expect(r2.valid).toBe(false);
  });

  test('rejects total mismatch', () => {
    // 60 + 30 = 90, not 100 - should reject
    const result = validateSplit(100, [
      { personId: 'p1', shareRupees: 60 },
      { personId: 'p2', shareRupees: 30 },
    ]);
    expect(result.valid).toBe(false);
    expect(result.message).toContain('does not match');
  });

  test('rejects duplicate participant IDs', () => {
    const result = validateSplit(100, [
      { personId: 'p1', shareRupees: 50 },
      { personId: 'p1', shareRupees: 50 }, // duplicate
    ]);
    expect(result.valid).toBe(false);
    expect(result.message).toContain('Duplicate');
  });

  test('rejects empty participant IDs', () => {
    const result = validateSplit(100, [
      { personId: '', shareRupees: 50 },
      { personId: 'p2', shareRupees: 50 },
    ]);
    expect(result.valid).toBe(false);
    expect(result.message).toContain('empty');
  });
});

describe('Split Calculation - calculatePersonShare', () => {
  test('exposes incomplete allocation with remaining unallocated amount', () => {
    const result = calculatePersonShare(100, { p1: 30, p2: 30 }, 2);
    expect(result.isComplete).toBe(false);
    expect(result.unallocatedRupees).toBe(40);
    expect(result.unallocatedMinor).toBe(4000);
    expect(result.shares.p1).toBe(30);
    expect(result.shares.p2).toBe(30);
  });

  test('marks split complete when allocations sum to total', () => {
    const result = calculatePersonShare(100, { p1: 50, p2: 50 }, 2);
    expect(result.isComplete).toBe(true);
    expect(result.unallocatedRupees).toBe(0);
    expect(result.unallocatedMinor).toBe(0);
    expect(result.shares.p1).toBe(50);
    expect(result.shares.p2).toBe(50);
  });

  test('rejects incomplete allocations when requireComplete is true', () => {
    expect(() => {
      calculatePersonShare(100, { p1: 30, p2: 30 }, 2, { requireComplete: true });
    }).toThrow('Incomplete split allocation: ₹40 remaining unallocated');
  });

  test('rejects allocated shares exceeding total', () => {
    expect(() => {
      calculatePersonShare(100, { p1: 70, p2: 50 }, 2);
    }).toThrow('Allocated shares (₹120) exceed total (₹100)');
  });

  test('rejects negative share amounts', () => {
    expect(() => {
      calculatePersonShare(100, { p1: -10, p2: 110 }, 2);
    }).toThrow('Invalid share amount');
  });

  test('rejects NaN share amounts', () => {
    expect(() => {
      calculatePersonShare(100, { p1: NaN, p2: 100 }, 2);
    }).toThrow('Invalid share amount');
  });

  test('rejects Infinity share amounts', () => {
    expect(() => {
      calculatePersonShare(100, { p1: Infinity, p2: 100 }, 2);
    }).toThrow('Invalid share amount');
  });
});

describe('Split Calculation - splitEqualAmount', () => {
  test('payer receives the rounding remainder', () => {
    // ₹1 split among 3 people = 0.34, 0.33, 0.33 (total ₹1.00)
    // 1 rupee = 100 paise, 100 / 3 = 33 remainder 1 (paise)
    const result = splitEqualAmount(1, ['p1', 'p2', 'p3'], 'p1');
    expect(result.length).toBe(3);
    // Payer gets base + remainder = 33 + 1 = 34 paise = ₹0.34
    // Others get base = 33 paise = ₹0.33 each
    expect(result[0].shareRupees).toBe(0.34); // payer
    expect(result[1].shareRupees).toBe(0.33); // second
    expect(result[2].shareRupees).toBe(0.33); // third
    // Total should be exact
    const total = result.reduce((sum, s) => sum + s.shareRupees, 0);
    expect(total).toBeCloseTo(1.00);
  });

  test('throws when payerId not in participantIds', () => {
    expect(() => {
      splitEqualAmount(100, ['p1', 'p2'], 'p3');
    }).toThrow('payerId must be');
  });

  test('throws when payerId is empty', () => {
    expect(() => {
      splitEqualAmount(100, ['p1', 'p2'], '');
    }).toThrow('payerId must be');
  });

  test('handles exact division (no remainder)', () => {
    // ₹1 split among 2 people = 0.50 each, no remainder
    const result = splitEqualAmount(1, ['p1', 'p2'], 'p1');
    expect(result[0].shareRupees).toBe(0.50);
    expect(result[1].shareRupees).toBe(0.50);
    const total = result.reduce((sum, s) => sum + s.shareRupees, 0);
    expect(total).toBeCloseTo(1.00);
  });
});

describe('Split Calculation - splitCustomAmount', () => {
  test('rejects negative individual amounts', () => {
    const result = splitCustomAmount(100, [
      { personId: 'p1', shareRupees: -50 },
      { personId: 'p2', shareRupees: 150 },
    ]);
    expect(result[0].success).toBe(false);
    expect(result[1].success).toBe(false);
  });

  test('rejects NaN individual amounts', () => {
    const result = splitCustomAmount(100, [
      { personId: 'p1', shareRupees: NaN },
      { personId: 'p2', shareRupees: 100 },
    ]);
    expect(result[0].success).toBe(false);
  });

  test('rejects Infinity individual amounts', () => {
    const result = splitCustomAmount(100, [
      { personId: 'p1', shareRupees: Infinity },
      { personId: 'p2', shareRupees: 100 },
    ]);
    expect(result[0].success).toBe(false);
  });

  test('valid custom split with exact total', () => {
    const result = splitCustomAmount(100, [
      { personId: 'p1', shareRupees: 60 },
      { personId: 'p2', shareRupees: 40 },
    ]);
    expect(result[0].success).toBe(true);
    expect(result[1].success).toBe(true);
    expect(result[0].shareMinor).toBe(6000); // 60 * 100
    expect(result[1].shareMinor).toBe(4000); // 40 * 100
  });

  test('rejects total mismatch', () => {
    const result = splitCustomAmount(100, [
      { personId: 'p1', shareRupees: 55 },
      { personId: 'p2', shareRupees: 30 },
    ]);
    expect(result[0].success).toBe(false);
    expect(result[1].success).toBe(false);
  });

  test('rejects duplicate participant IDs', () => {
    const result = splitCustomAmount(100, [
      { personId: 'p1', shareRupees: 50 },
      { personId: 'p1', shareRupees: 50 }, // duplicate
    ]);
    expect(result[0].success).toBe(false);
    expect(result[1].success).toBe(false);
  });
});

describe('Split Calculation - splitSummary', () => {
  test('valid summary', () => {
    const result = splitSummary(100, [
      { personId: 'p1', shareRupees: 60 },
      { personId: 'p2', shareRupees: 40 },
    ]);
    expect(result.valid).toBe(true);
    expect(result.sharesRupees['p1']).toBe(60);
    expect(result.sharesRupees['p2']).toBe(40);
  });

  test('rejects duplicate IDs', () => {
    const result = splitSummary(100, [
      { personId: 'p1', shareRupees: 50 },
      { personId: 'p1', shareRupees: 50 },
    ]);
    expect(result.valid).toBe(false);
  });

  test('rejects total mismatch', () => {
    const result = splitSummary(100, [
      { personId: 'p1', shareRupees: 55 },
      { personId: 'p2', shareRupees: 30 },
    ]);
    expect(result.valid).toBe(false);
  });
});
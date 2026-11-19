import {
  addPerson,
  getPeople,
  loadPeople,
  findPersonById,
  normalizePhone,
} from '../lib/people';
import type { Person, Loan } from '../types/expense';

// Mock AsyncStorage for testing
const mockStorage: Record<string, string> = {};

beforeEach(() => {
  Object.keys(mockStorage).forEach((key) => delete mockStorage[key]);
  // @ts-ignore
  const AsyncStorage = require('@react-native-async-storage/async-storage').default;
  AsyncStorage.setItem = async (key: string, value: string) => {
    mockStorage[key] = value;
  };
  AsyncStorage.getItem = async (key: string) => Promise.resolve(mockStorage[key] || null);
});

describe('People UI - Data and Interaction Helpers', () => {
  beforeEach(() => {
    mockStorage['@expense-tracker:people-v1'] = JSON.stringify([]);
    mockStorage['@expense-tracker:people-v1:backup-v1'] = JSON.stringify([]);
  });

  test('searches people by name (case-insensitive) and phone number', async () => {
    await addPerson('Alice Sharma', [{ raw: '+91 9876543210', label: 'mobile' }]);
    await addPerson('Bob Verma', [{ raw: '+91 9123456789', label: 'work' }]);

    const all = await getPeople();
    expect(all).toHaveLength(2);

    // Filter by name
    const queryName = 'alice';
    const filteredByName = all.filter((p) =>
      p.name.toLowerCase().includes(queryName)
    );
    expect(filteredByName).toHaveLength(1);
    expect(filteredByName[0].name).toBe('Alice Sharma');

    // Filter by phone
    const queryPhone = '912345';
    const filteredByPhone = all.filter((p) =>
      p.phoneNumbers.some(
        (pn) => pn.raw.includes(queryPhone) || pn.normalized.includes(queryPhone)
      )
    );
    expect(filteredByPhone).toHaveLength(1);
    expect(filteredByPhone[0].name).toBe('Bob Verma');
  });

  test('calculates outstanding balance from loans correctly for a person', () => {
    const loans: Loan[] = [
      {
        id: 'l1',
        person: 'Alice',
        amount: 500,
        type: 'lent',
        status: 'pending',
        dateGiven: '2026-09-01T12:00:00.000Z',
        createdAt: '2026-09-01T12:00:00.000Z',
      },
      {
        id: 'l2',
        person: 'Alice',
        amount: 170,
        type: 'borrowed',
        status: 'pending',
        dateGiven: '2026-09-02T12:00:00.000Z',
        createdAt: '2026-09-02T12:00:00.000Z',
      },
      {
        id: 'l3',
        person: 'Alice',
        amount: 200,
        type: 'lent',
        status: 'settled',
        dateGiven: '2026-08-01T12:00:00.000Z',
        createdAt: '2026-08-01T12:00:00.000Z',
      },
      {
        id: 'l4',
        person: 'Bob',
        amount: 300,
        type: 'borrowed',
        status: 'pending',
        dateGiven: '2026-09-03T12:00:00.000Z',
        createdAt: '2026-09-03T12:00:00.000Z',
      },
    ];

    // Helper function used in PeopleScreen & PersonDetailsScreen
    const getBalance = (name: string) => {
      const personLoans = loans.filter(
        (l) => l.person.trim().toLowerCase() === name.trim().toLowerCase()
      );
      const pending = personLoans.filter((l) => l.status === 'pending');
      const lent = pending
        .filter((l) => l.type === 'lent')
        .reduce((sum, l) => sum + l.amount, 0);
      const borrowed = pending
        .filter((l) => l.type === 'borrowed')
        .reduce((sum, l) => sum + l.amount, 0);
      const net = lent - borrowed;
      return { lent, borrowed, net, pendingCount: pending.length };
    };

    // Alice: Lent 500, Borrowed 170 => Net = 500 - 170 = 330 (She owes user 330)
    const aliceBal = getBalance('Alice');
    expect(aliceBal.lent).toBe(500);
    expect(aliceBal.borrowed).toBe(170);
    expect(aliceBal.net).toBe(330);
    expect(aliceBal.pendingCount).toBe(2);

    // Bob: Borrowed 300 => Net = -300 (User owes Bob 300)
    const bobBal = getBalance('Bob');
    expect(bobBal.lent).toBe(0);
    expect(bobBal.borrowed).toBe(300);
    expect(bobBal.net).toBe(-300);
    expect(bobBal.pendingCount).toBe(1);

    // Charlie: No loans => Net = 0
    const charlieBal = getBalance('Charlie');
    expect(charlieBal.net).toBe(0);
    expect(charlieBal.pendingCount).toBe(0);
  });

  test('contact import handles new contact creation and duplicate detection', async () => {
    // 1. Import first contact from phone
    const res1 = await addPerson('Rohan Kumar', [
      { raw: '+91 9876543210', label: 'mobile' },
    ], 'contacts');

    expect(res1.alreadyExists).toBe(false);
    expect(res1.person?.source).toBe('contacts');
    expect(res1.person?.phoneNumbers[0].normalized).toBe('919876543210');

    // 2. Import another contact with same number but different formatting and name
    const res2 = await addPerson('Rohan (Work)', [
      { raw: '09876543210', label: 'work' },
    ], 'contacts');

    expect(res2.alreadyExists).toBe(true);
    expect(res2.duplicate?.existing.id).toBe(res1.person?.id);
    expect(res2.person).toBeNull();
  });
});

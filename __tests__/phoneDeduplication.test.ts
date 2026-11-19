import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  deduplicatePhoneNumbers,
  normalizePhone,
  addPerson,
  loadPeople,
  savePeople,
} from '../lib/people';
import type { Person } from '../types/expense';

const mockStorage: Record<string, string> = {};

jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(async (key: string) => mockStorage[key] || null),
  setItem: jest.fn(async (key: string, value: string) => {
    mockStorage[key] = value;
  }),
  removeItem: jest.fn(async (key: string) => {
    delete mockStorage[key];
  }),
  clear: jest.fn(async () => {
    Object.keys(mockStorage).forEach((k) => delete mockStorage[k]);
  }),
}));

describe('Phone Number Deduplication & Normalization', () => {
  beforeEach(() => {
    Object.keys(mockStorage).forEach((k) => delete mockStorage[k]);
  });

  test('deduplicates identical phone numbers in an array', () => {
    const input = [
      { raw: '+91 98765 43210', label: 'mobile' },
      { raw: '+91 98765 43210', label: 'work' },
      { raw: '+91 98765 43210', label: 'home' },
    ];

    const deduplicated = deduplicatePhoneNumbers(input);
    expect(deduplicated.length).toBe(1);
    expect(deduplicated[0].raw).toBe('+91 98765 43210');
    expect(deduplicated[0].normalized).toBe('919876543210');
  });

  test('deduplicates different Indian formatting variants of the same phone number', () => {
    const input = [
      { raw: '+91 98765 43210', label: 'mobile' },
      { raw: '9876543210', label: 'work' },
      { raw: '09876543210', label: 'home' },
      { raw: '919876543210', label: 'other' },
    ];

    const deduplicated = deduplicatePhoneNumbers(input);
    expect(deduplicated.length).toBe(1);
    expect(deduplicated[0].normalized).toBe('919876543210');
  });

  test('preserves distinct phone numbers for the same contact', () => {
    const input = [
      { raw: '+91 98765 43210', label: 'mobile' },
      { raw: '9876543210', label: 'work' }, // duplicate of first
      { raw: '+91 91234 56789', label: 'home' }, // distinct number
    ];

    const deduplicated = deduplicatePhoneNumbers(input);
    expect(deduplicated.length).toBe(2);
    expect(deduplicated[0].normalized).toBe('919876543210');
    expect(deduplicated[1].normalized).toBe('919123456789');
  });

  test('addPerson removes duplicate contact numbers before saving', async () => {
    const contactNumbers = [
      { raw: '+91 98765 43210', label: 'mobile' },
      { raw: '9876543210', label: 'WhatsApp' },
      { raw: '09876543210', label: 'SIM' },
    ];

    const result = await addPerson('Pranav', contactNumbers, 'contacts');
    expect(result.person).toBeTruthy();
    expect(result.person?.phoneNumbers.length).toBe(1);
    expect(result.person?.phoneNumbers[0].normalized).toBe('919876543210');

    // Verify stored in storage
    const loaded = await loadPeople();
    const found = loaded.find((p) => p.name === 'Pranav');
    expect(found?.phoneNumbers.length).toBe(1);
  });

  test('loadPeople deduplicates existing stored records with duplicate phone numbers', async () => {
    // Simulate legacy storage containing a person with 3 duplicated phone numbers
    const legacyPerson: Person = {
      id: 'pers_legacy_1',
      name: 'Legacy Contact',
      phoneNumbers: [
        { raw: '+91 98765 43210', normalized: '919876543210', label: 'mobile' },
        { raw: '9876543210', normalized: '919876543210', label: 'work' },
        { raw: '+91 98765 43210', normalized: '919876543210', label: 'mobile' },
        { raw: '+91 99999 88888', normalized: '919999988888', label: 'other' },
      ],
      source: 'contacts',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    };

    mockStorage['@expense-tracker:people-v1'] = JSON.stringify([legacyPerson]);

    const loaded = await loadPeople();
    expect(loaded.length).toBe(1);
    // Should safely reduce the 3 duplicate entries down to 1, while preserving the other distinct number
    expect(loaded[0].phoneNumbers.length).toBe(2);
    expect(loaded[0].phoneNumbers[0].normalized).toBe('919876543210');
    expect(loaded[0].phoneNumbers[1].normalized).toBe('919999988888');
  });
});

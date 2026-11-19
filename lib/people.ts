import AsyncStorage from '@react-native-async-storage/async-storage';
import type { Person } from '../types/expense';
import { parsePhoneNumberFromString, formatNumber } from 'libphonenumber-js';
import { minorUnits, rupees } from '../lib/expenses';

const PEOPLE_KEY = '@expense-tracker:people-v1';
const PEOPLE_BACKUP_KEY = '@expense-tracker:people-v1:backup-v1';

/** Normalize a raw phone number to canonical E.164 format (without leading +). */
/* eslint-disable @typescript-eslint/no-explicit-any */
export function normalizePhone(raw: string): { normalized: string; original: string; valid: boolean } {
  if (!raw) return { normalized: '', original: '', valid: false };

  const original = raw.trim();
  if (original.length === 0) return { normalized: '', original: '', valid: false };

  // Try parsing the number with India as default country
  let normalized = original;
  let valid = false;

  try {
    let parsed = parsePhoneNumberFromString(original, 'IN');
    if (!parsed && !original.startsWith('+')) {
      parsed = parsePhoneNumberFromString('+' + original, 'IN');
    }
    if (parsed && parsed.isValid()) {
      valid = true;
      // Use parsed.number which already includes country code (+91)
      // Strip the leading + for internal storage (e.g. 919876543210)
      normalized = parsed.number.replace(/^\+/, '');
    }
  } catch (e) {
    // Parsing failed - keep original
  }

  if (!valid) {
    // Number is invalid or incomplete - return as-is (but marked invalid)
    return { normalized: original, original, valid: false };
  }

  return { normalized, original, valid: true };
}

/**
 * Deduplicate an array of phone numbers using canonical normalized numbers.
 * Preserves the original formatted number and label of unique entries.
 * Distinct phone numbers belonging to the same contact are preserved.
 */
export function deduplicatePhoneNumbers<T extends { raw: string; normalized?: string; label?: string }>(
  phones: T[]
): (T & { normalized: string })[] {
  if (!phones || !Array.isArray(phones) || phones.length === 0) return [];

  const seen = new Set<string>();
  const result: (T & { normalized: string })[] = [];

  for (const item of phones) {
    if (!item || typeof item.raw !== 'string' || !item.raw.trim()) continue;

    const res = normalizePhone(item.raw);
    const canonicalNormalized =
      res.valid && res.normalized
        ? res.normalized
        : item.normalized
        ? item.normalized.replace(/[^\d]/g, '')
        : item.raw.replace(/[^\d]/g, '');
    const key = canonicalNormalized || item.raw.trim();

    if (seen.has(key)) {
      continue;
    }
    seen.add(key);

    result.push({
      ...item,
      raw: item.raw.trim(),
      normalized:
        res.valid && res.normalized
          ? res.normalized
          : item.normalized || res.normalized || item.raw.trim(),
      label: item.label || 'mobile',
    });
  }

  return result;
}

/** Load people from AsyncStorage, with backup recovery and validation. */
export async function loadPeople(): Promise<Person[]> {
  try {
    const raw = await AsyncStorage.getItem(PEOPLE_KEY);
    if (!raw) {
      // Primary data doesn't exist - try backup recovery with 'missing' reason
      return recoverFromBackup('missing');
    }
    let people: unknown[];
    try {
      people = JSON.parse(raw);
    } catch (parseError) {
      // Primary JSON is corrupted - try backup recovery with 'corrupted' reason
      console.warn('Primary people data corrupted (JSON parse error), attempting backup recovery:', parseError);
      return recoverFromBackup('corrupted');
    }

    if (!Array.isArray(people)) {
      console.warn('Primary people data is not an array, attempting backup recovery');
      return recoverFromBackup('corrupted');
    }

    // Validate each entry - use isValidPerson for schema validation
    const validPeople = people.filter(isValidPerson);

    // A valid empty primary registry must be accepted as intentionally empty.
    // Recover only when the primary is missing or genuinely corrupt.
    // Do NOT interpret a valid [] as a reason to restore stale backup.

    // Also validate nested phone number records and safely deduplicate
    const fullyValidPeople = validPeople.map((p) => {
      const person = p as Person;
      // Validate phoneNumbers array structure
      if (!Array.isArray(person.phoneNumbers)) {
        console.warn('Person has invalid phoneNumbers, keeping as-is:', person.id);
        return person;
      }
      // Validate each phone number record has required fields
      const validatedPhones = (person.phoneNumbers as unknown[]).filter(
        (pn): pn is { raw: string; normalized: string; label?: string } => typeof pn === 'object' && pn !== null && 'raw' in pn && typeof (pn as { raw: string }).raw === 'string' && 'normalized' in pn && typeof (pn as { normalized: string }).normalized === 'string'
      );
      const deduplicatedPhones = deduplicatePhoneNumbers(validatedPhones);
      return { ...person, phoneNumbers: deduplicatedPhones };
    });

    return fullyValidPeople;
  } catch (error) {
    console.error('Error loading people:', error);
    // Storage failure - re-throw so caller can distinguish from empty registry
    throw error;
  }
}

/** Recovery from backup when primary data is missing or corrupted. */
async function recoverFromBackup(primaryReason: 'missing' | 'corrupted'): Promise<Person[]> {
  try {
    // Do not swallow AsyncStorage read failures with .catch(() => null)
    const backupRaw = await AsyncStorage.getItem(PEOPLE_BACKUP_KEY);
    if (backupRaw) {
      let backup: unknown[];
      try {
        backup = JSON.parse(backupRaw);
      } catch (backupError) {
        console.warn('Backup data JSON parse error:', backupError);
        // Primary is missing/corrupted AND backup is unreadable - return error state
        throw new Error('Primary storage missing/corrupted and backup is unreadable');
      }

      if (!Array.isArray(backup)) {
        throw new Error('Primary storage missing/corrupted and backup is unreadable');
      }

      // Validate each entry - use isValidPerson for schema validation
      const validPeople = backup.filter(isValidPerson);

      if (validPeople.length > 0) {
        // Also validate nested phone number records
        const fullyValidPeople = validPeople.map((p) => {
          const person = p as Person;
          if (!Array.isArray(person.phoneNumbers)) {
            console.warn('Backup person has invalid phoneNumbers, keeping as-is:', person.id);
            return person;
          }
          const validatedPhones = (person.phoneNumbers as unknown[]).filter(
            (pn): pn is { raw: string; normalized: string; label?: string } => typeof pn === 'object' && pn !== null && 'raw' in pn && typeof (pn as { raw: string }).raw === 'string' && 'normalized' in pn && typeof (pn as { normalized: string }).normalized === 'string'
          );
          const deduplicatedPhones = deduplicatePhoneNumbers(validatedPhones);
          return { ...person, phoneNumbers: deduplicatedPhones };
        });

        // Repopulate primary storage with recovered data
        await AsyncStorage.setItem(PEOPLE_KEY, JSON.stringify(fullyValidPeople));
        return fullyValidPeople;
      }
      
      if (primaryReason === 'corrupted') {
        throw new Error('Primary storage is corrupted and backup contains no valid records');
      }
      return [];
    }

    if (primaryReason === 'corrupted') {
      throw new Error('Primary storage is corrupted and backup is missing');
    }

    // Primary was missing and backup is missing (initial clean state)
    return [];
  } catch (error) {
    console.error('Error during backup recovery:', error);
    // Storage failure - re-throw so caller can distinguish from empty registry
    throw error;
  }
}

/** Validate a person record schema. */
function isValidPerson(p: unknown): p is Person {
  if (!p || typeof p !== 'object') return false;
  if (!('id' in p)) return false;
  if (!('name' in p)) return false;
  if (!Array.isArray((p as Person).phoneNumbers)) return false;
  if (!('source' in p)) return false;
  if (!('createdAt' in p)) return false;
  return (
    typeof (p as Person).id === 'string' &&
    typeof (p as Person).name === 'string' &&
    typeof (p as Person).source === 'string' &&
    typeof (p as Person).createdAt === 'string' &&
    // Validate phone number records have required fields
    (p as Person).phoneNumbers.every(
      (pn) => pn && typeof pn === 'object' && typeof (pn as { raw: string }).raw === 'string' && typeof (pn as { normalized: string }).normalized === 'string'
    )
  );
}

/** Internal unlocked save to AsyncStorage with backup. */
async function _savePeopleUnlocked(people: Person[]): Promise<void> {
  const raw = JSON.stringify(people);
  await AsyncStorage.setItem(PEOPLE_KEY, raw);
  await AsyncStorage.setItem(PEOPLE_BACKUP_KEY, raw);
}

/** Shared promise chain for serializing all registry mutations (add, archive, save). */
let mutationQueue: Promise<unknown> = Promise.resolve();

/**
 * Execute an operation within the serialized mutation queue.
 * Guarantees FIFO execution and ensures the queue always recovers even if an operation fails.
 */
export function runInMutationQueue<T>(operation: () => Promise<T>): Promise<T> {
  const result = mutationQueue.then(
    () => operation(),
    () => operation()
  );
  // Absorb errors on the internal queue chain so subsequent operations are never permanently blocked
  mutationQueue = result.catch(() => {});
  return result;
}

/** Save people to AsyncStorage with backup, serialized through the mutation queue. */
export async function savePeople(people: Person[]): Promise<void> {
  return runInMutationQueue(() => _savePeopleUnlocked(people));
}

/** Add a person manually. Returns a structured result with duplicate info. */
export async function addPerson(
  name: string,
  phoneNumbers?: { raw: string; normalized?: string; label?: string }[],
  source: 'contacts' | 'manual' = 'manual'
): Promise<{
  person: Person | null;
  duplicate: { existing: Person; matchedPhones: string[]; allMatches?: Person[] | undefined } | null;
  alreadyExists: boolean;
}> {
  return runInMutationQueue(() => _addPersonUnlocked(name, phoneNumbers, source));
}

async function _addPersonUnlocked(
  name: string,
  phoneNumbers?: { raw: string; normalized?: string; label?: string }[],
  source: 'contacts' | 'manual' = 'manual'
): Promise<{
  person: Person | null;
  duplicate: { existing: Person; matchedPhones: string[]; allMatches?: Person[] | undefined } | null;
  alreadyExists: boolean;
}> {
  const trimmedName = name.trim();
  if (!trimmedName) {
    throw new Error('Person name is required');
  }

  const people = await loadPeople();

  // Deduplicate incoming phone numbers first
  const uniqueInputPhones = deduplicatePhoneNumbers(phoneNumbers || []);

  // Normalize and check for duplicate by normalized phone number
  const matchedExisting: Map<string, Person> = new Map();
  const matchedPhones: string[] = [];

  if (uniqueInputPhones.length > 0) {
    for (const pn of uniqueInputPhones) {
      const { normalized, valid } = normalizePhone(pn.raw);
      if (valid && normalized.length > 0) {
        for (const existing of people) {
          for (const existingPhone of existing.phoneNumbers.map((pn) => pn.normalized)) {
            if (normalized === existingPhone && !matchedPhones.includes(existing.id)) {
              matchedPhones.push(existing.id);
              matchedExisting.set(existing.id, existing);
            }
          }
        }
      }
    }
  }

  if (matchedExisting.size > 0) {
    // Return ALL matching people - let the user choose, never automatically select first
    const existingPeopleArray = Array.from(matchedExisting.values());
    return {
      person: null,
      duplicate: {
        existing: existingPeopleArray[0], // First match for backward compatibility UI pattern
        matchedPhones: matchedPhones,
        allMatches: existingPeopleArray,
      },
      alreadyExists: true,
    };
  }

  // Check if a person with the same name already exists (but different phone)
  const nameExists = people.some(
    (p) => p.name.toLowerCase() === trimmedName.toLowerCase()
  );

  // Normalize the input phone numbers for storage
  const normalizedPhoneNumbers: { raw: string; normalized: string; label?: string }[] = [];
  if (uniqueInputPhones.length > 0) {
    for (const pn of uniqueInputPhones) {
      const { normalized, valid } = normalizePhone(pn.raw);
      if (valid && normalized.length > 0) {
        normalizedPhoneNumbers.push({
          raw: pn.raw,
          normalized,
          label: pn.label,
        });
      }
    }
  }

  const newPerson: Person = {
    id: 'pers_' + Math.random().toString(36).substr(2, 9) + Date.now().toString(36),
    name: trimmedName,
    phoneNumbers: normalizedPhoneNumbers.length > 0 ? normalizedPhoneNumbers : [],
    source,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  const updatedPeople = [...people, newPerson];
  await _savePeopleUnlocked(updatedPeople);
  return {
    person: newPerson,
    duplicate: null,
    alreadyExists: nameExists,
  };
}

/** Find a person by their application-generated ID. */
export async function findPersonById(id: string): Promise<Person | undefined> {
  const people = await loadPeople();
  return people.find((p) => p.id === id);
}

/** Find people by normalized phone number. Returns structured result. */
export async function findPersonByNormalizedPhone(
  normalized: string
): Promise<{ person: Person | null; matched: boolean }> {
  const people = await loadPeople();
  const found = people.find((p) =>
    p.phoneNumbers.some((pn) => pn.normalized === normalized)
  );
  return { person: found || null, matched: !!found };
}

async function _archivePersonUnlocked(id: string): Promise<Person[]> {
  const people = await loadPeople();
  const archived = people.map((p) =>
    p.id === id ? { ...p, isArchived: true, updatedAt: new Date().toISOString() } : p
  );
  await _savePeopleUnlocked(archived);
  return archived;
}

/** Archive a person (retains historical transactions), serialized through the mutation queue. */
export async function archivePerson(id: string): Promise<Person[]> {
  return runInMutationQueue(() => _archivePersonUnlocked(id));
}

async function _unarchivePersonUnlocked(id: string): Promise<Person[]> {
  const people = await loadPeople();
  const unarchived = people.map((p) =>
    p.id === id ? { ...p, isArchived: false, updatedAt: new Date().toISOString() } : p
  );
  await _savePeopleUnlocked(unarchived);
  return unarchived;
}

/** Unarchive/reactivate a person, serialized through the mutation queue. */
export async function unarchivePerson(id: string): Promise<Person[]> {
  return runInMutationQueue(() => _unarchivePersonUnlocked(id));
}

/** Update an existing person record, serialized through the mutation queue. */
export async function updatePerson(
  id: string,
  updates: Partial<Omit<Person, 'id' | 'createdAt'>>
): Promise<Person | null> {
  return runInMutationQueue(async () => {
    const people = await loadPeople();
    const index = people.findIndex((p) => p.id === id);
    if (index === -1) return null;
    const updatedPhones = updates.phoneNumbers
      ? deduplicatePhoneNumbers(updates.phoneNumbers)
      : people[index].phoneNumbers;
    const updated: Person = {
      ...people[index],
      ...updates,
      phoneNumbers: updatedPhones,
      updatedAt: new Date().toISOString(),
    };
    const next = [...people];
    next[index] = updated;
    await _savePeopleUnlocked(next);
    return updated;
  });
}

/** Get people, optionally including archived. */
export async function getPeople(includeArchived = false): Promise<Person[]> {
  const people = await loadPeople();
  if (includeArchived) return people;
  return people.filter((p) => !p.isArchived);
}

/** Validate split calculation with participant IDs. */
export function validateSplit(
  total: number,
  shares: { personId: string; shareRupees: number }[]
): { valid: boolean; message: string } {
  if (typeof total !== 'number' || !isFinite(total) || total < 0) {
    return { valid: false, message: 'Total must be a non-negative finite number' };
  }

  // Explicitly reject negative, NaN, and Infinity individual allocations before total check
  for (const s of shares) {
    if (typeof s.shareRupees !== 'number' || !isFinite(s.shareRupees) || s.shareRupees < 0) {
      return {
        valid: false,
        message: `Invalid share amount for person ${s.personId || 'unknown'}: must be non-negative finite number`,
      };
    }
  }

  // Check for duplicate participant IDs
  const ids = shares.map((s) => s.personId);
  const duplicateId = ids.find((id, index) => ids.indexOf(id) !== index);
  if (duplicateId) {
    return { valid: false, message: `Duplicate participant ID: ${duplicateId}` };
  }

  // Check for empty participant IDs
  const hasEmptyId = ids.some((id) => !id || id.trim() === '');
  if (hasEmptyId) {
    return { valid: false, message: 'Participant ID must not be empty' };
  }

  const totalMinor = minorUnits(total);
  const givenMinor = shares.reduce(
    (sum, s) => sum + minorUnits(s.shareRupees),
    0
  );

  if (givenMinor !== totalMinor) {
    return { valid: false, message: `Total share amount (₹${givenMinor / 100}) does not match total (₹${totalMinor / 100})` };
  }

  return { valid: true, message: 'Split is valid' };
}

export interface PersonShareResult {
  shares: Record<string, number>;
  unallocatedRupees: number;
  unallocatedMinor: number;
  isComplete: boolean;
}

/** Calculate each person's share from a record of shares, exposing incomplete allocations. */
export function calculatePersonShare(
  total: number,
  personShares: Record<string, number>,
  participantCount?: number,
  options?: { requireComplete?: boolean }
): PersonShareResult {
  if (typeof total !== 'number' || !isFinite(total) || total < 0) {
    throw new Error('Total must be a non-negative finite number');
  }

  const totalMinor = minorUnits(total);
  const allocatedMinor: Record<string, number> = {};
  let allocatedTotalMinor = 0;

  for (const [personId, shareRupees] of Object.entries(personShares)) {
    if (typeof shareRupees !== 'number' || !isFinite(shareRupees) || shareRupees < 0) {
      throw new Error(`Invalid share amount for person ${personId}: must be non-negative finite number`);
    }
    const shareMinor = minorUnits(shareRupees);
    allocatedMinor[personId] = shareMinor;
    allocatedTotalMinor += shareMinor;
  }

  // Validate that allocated shares do not exceed total
  if (allocatedTotalMinor > totalMinor) {
    throw new Error(`Allocated shares (₹${allocatedTotalMinor / 100}) exceed total (₹${totalMinor / 100})`);
  }

  const unallocatedMinor = totalMinor - allocatedTotalMinor;
  const unallocatedRupees = rupees(unallocatedMinor);
  const isComplete = unallocatedMinor === 0;

  if (options?.requireComplete && !isComplete) {
    throw new Error(`Incomplete split allocation: ₹${unallocatedRupees} remaining unallocated`);
  }

  const shares: Record<string, number> = {};
  for (const [personId, shareMinor] of Object.entries(allocatedMinor)) {
    shares[personId] = rupees(shareMinor);
  }

  return {
    shares,
    unallocatedRupees,
    unallocatedMinor,
    isComplete,
  };
}

/** Group summary for a split expense. */
export function splitSummary(
  total: number,
  shares: { personId: string; shareRupees: number }[]
): { totalRupees: number; sharesRupees: Record<string, number>; valid: boolean } {
  // Validate using the improved validateSplit
  const validation = validateSplit(total, shares);
  if (!validation.valid) {
    return { totalRupees: total, sharesRupees: {}, valid: false };
  }

  // Check for duplicate participant IDs
  const ids = shares.map((s) => s.personId);
  const duplicateId = ids.find((id, index) => ids.indexOf(id) !== index);
  if (duplicateId) {
    return { totalRupees: total, sharesRupees: {}, valid: false };
  }

  const sharesRupees: Record<string, number> = {};
  for (const s of shares) {
    sharesRupees[s.personId] = s.shareRupees;
  }
  return {
    totalRupees: total,
    sharesRupees,
    valid: true,
  };
}

/** Equal split with deterministic rounding.
// The payer always gets the remainder to ensure total is exact.
*/
export function splitEqualAmount(
  total: number,
  participantIds: string[],
  payerId: string
): { personId: string; shareRupees: number }[] {
  if (!participantIds || participantIds.length === 0) {
    return [];
  }

  // Validate payerId exists in participantIds
  if (!payerId || !participantIds.includes(payerId)) {
    throw new Error('payerId must be a non-empty string present in participantIds');
  }

  const totalMinor = minorUnits(total);
  const participantCount = participantIds.length;
  const baseShareMinor = Math.floor(totalMinor / participantCount);
  const remainderMinor = totalMinor % participantCount;

  const shares: { personId: string; shareRupees: number }[] = [];
  for (let i = 0; i < participantCount; i++) {
    // Payer gets the remainder, others get base share
    const isPayer = participantIds[i] === payerId;
    const shareMinor = isPayer ? baseShareMinor + remainderMinor : baseShareMinor;
    const shareRupees = rupees(shareMinor);
    shares.push({ personId: participantIds[i], shareRupees });
  }

  return shares;
}

/** Custom split amount with validation.
// shares: array of { personId, shareRupees }
// Validates duplicates and amounts, returns per-person results.
*/
export function splitCustomAmount(
  total: number,
  shares: { personId: string; shareRupees: number }[]
): { personId: string; success: boolean; shareMinor: number }[] {
  const totalMinor = minorUnits(total);
  const givenMinor = shares.reduce(
    (sum, s) => sum + minorUnits(s.shareRupees),
    0
  );

  // Check for negative, NaN or Infinity individual amounts
  for (const s of shares) {
    if (typeof s.shareRupees !== 'number' || !isFinite(s.shareRupees) || s.shareRupees < 0) {
      return shares.map((s) => ({
        personId: s.personId,
        success: false,
        shareMinor: minorUnits(s.shareRupees),
      }));
    }
  }

  if (givenMinor !== totalMinor) {
    return shares.map((s) => ({
      personId: s.personId,
      success: false,
      shareMinor: minorUnits(s.shareRupees),
    }));
  }

  // Check for duplicate participant IDs
  const ids = shares.map((s) => s.personId);
  const hasDuplicate = ids.some((id, index) => ids.indexOf(id) !== index);
  if (hasDuplicate) {
    return shares.map((s) => ({
      personId: s.personId,
      success: false,
      shareMinor: minorUnits(s.shareRupees),
    }));
  }

  return shares.map((s) => ({
    personId: s.personId,
    success: true,
    shareMinor: minorUnits(s.shareRupees),
  }));
}
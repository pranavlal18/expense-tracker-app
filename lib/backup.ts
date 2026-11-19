import AsyncStorage from '@react-native-async-storage/async-storage';
import type { Expense, Loan, Person } from '../types/expense';
import type {
  FinancialState,
  SharedExpense,
  LedgerEntry,
  Settlement,
  LoanCounterpartyMapping,
  LegacyCounterparty,
} from '../types/ledger';
import { DEFAULT_CATEGORIES, isCategoryList } from './categories';
import {
  FINANCIAL_STORAGE_KEYS,
  runInFinancialMutationQueue,
  saveStorageMetadata,
  loadFinancialState,
} from './financialStorage';
import { migrateLegacyLoans } from './loanMigration';

export const BACKUP_STORAGE_KEYS = {
  EXPENSES: '@expense-tracker:expenses-v1',
  EXPENSES_BACKUP: '@expense-tracker:expenses-v1:backup-v1',
  LOANS: '@expense-tracker:loans-v1',
  LOANS_BACKUP: '@expense-tracker:loans-v1:backup-v1',
  CATEGORIES: '@expense-tracker:categories-v1',
  CATEGORIES_BACKUP: '@expense-tracker:categories-v1:backup-v1',
  PEOPLE: '@expense-tracker:people-v1',
  PEOPLE_BACKUP: '@expense-tracker:people-v1:backup-v1',
  FINANCIAL: '@expense-tracker:financial-v1',
  FINANCIAL_BACKUP: '@expense-tracker:financial-v1:backup-v1',
  METADATA: '@expense-tracker:financial-metadata-v1',
  JOURNAL: '@expense-tracker:tx-journal-v1',
} as const;

export type BackupV1 = {
  version: 1;
  exportedAt: string;
  expenses: Expense[];
  loans: Loan[];
  categories: string[];
};

export type BackupV2 = {
  version: 2;
  exportedAt: string;
  people: Person[];
  expenses: Expense[];
  loans: Loan[];
  categories: string[];
  financialState: FinancialState;
  metadata?: {
    lastCommittedRevision?: number;
    lastCommittedTxId?: string;
  };
};

export type AnyBackup = BackupV1 | BackupV2;

export type ValidatedBackup = {
  version: 1 | 2;
  exportedAt: string;
  people: Person[];
  expenses: Expense[];
  loans: Loan[];
  categories: string[];
  financialState: FinancialState;
  metadata?: {
    lastCommittedRevision?: number;
    lastCommittedTxId?: string;
  };
};

export type BackupData = {
  expenses: Expense[];
  loans: Loan[];
  categories: string[];
  people?: Person[];
  financialState?: FinancialState;
};

function isNonEmptyString(v: unknown): v is string {
  return typeof v === 'string' && v.trim().length > 0;
}

function isPositiveInteger(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v) && Number.isInteger(v) && v > 0;
}

function isNonNegativeInteger(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v) && Number.isInteger(v) && v >= 0;
}

function validateExpense(e: unknown): void {
  if (typeof e !== 'object' || e === null) throw new Error('Invalid backup: expense must be an object');
  const o = e as Record<string, unknown>;
  if (!isNonEmptyString(o.id)) throw new Error('Invalid backup: expense id is required');
  if (typeof o.amount !== 'number' || !Number.isFinite(o.amount) || o.amount <= 0)
    throw new Error('Invalid backup: expense amount must be a number > 0');
  if (!isNonEmptyString(o.category)) throw new Error('Invalid backup: expense category is required');
  if (!isNonEmptyString(o.date)) throw new Error('Invalid backup: expense date is required');
  if (!isNonEmptyString(o.createdAt)) throw new Error('Invalid backup: expense createdAt is required');
  if (!isNonEmptyString(o.updatedAt)) throw new Error('Invalid backup: expense updatedAt is required');
}

function validateLoan(l: unknown): void {
  if (typeof l !== 'object' || l === null) throw new Error('Invalid backup: loan must be an object');
  const o = l as Record<string, unknown>;
  if (!isNonEmptyString(o.id)) throw new Error('Invalid backup: loan id is required');
  if (!isNonEmptyString(o.person)) throw new Error('Invalid backup: loan person is required');
  if (typeof o.amount !== 'number' || !Number.isFinite(o.amount) || o.amount <= 0)
    throw new Error('Invalid backup: loan amount must be a number > 0');
  if (o.type !== 'lent' && o.type !== 'borrowed')
    throw new Error("Invalid backup: loan type must be 'lent' or 'borrowed'");
  if (!isNonEmptyString(o.dateGiven)) throw new Error('Invalid backup: loan dateGiven is required');
  if (o.status !== 'pending' && o.status !== 'settled')
    throw new Error("Invalid backup: loan status must be 'pending' or 'settled'");
  if (!isNonEmptyString(o.createdAt)) throw new Error('Invalid backup: loan createdAt is required');
}

function validatePerson(p: unknown): void {
  if (typeof p !== 'object' || p === null) throw new Error('Invalid backup: person must be an object');
  const o = p as Record<string, unknown>;
  if (!isNonEmptyString(o.id)) throw new Error('Invalid backup: person id is required');
  if (!isNonEmptyString(o.name)) throw new Error('Invalid backup: person name is required');
  if (!Array.isArray(o.phoneNumbers)) throw new Error('Invalid backup: person phoneNumbers must be an array');
  for (const pn of o.phoneNumbers) {
    if (typeof pn !== 'object' || pn === null) throw new Error('Invalid backup: phoneNumber must be an object');
    if (typeof pn.raw !== 'string' || typeof pn.normalized !== 'string')
      throw new Error('Invalid backup: phoneNumber must contain raw and normalized strings');
  }
  if (o.source !== 'contacts' && o.source !== 'manual')
    throw new Error("Invalid backup: person source must be 'contacts' or 'manual'");
  if (!isNonEmptyString(o.createdAt)) throw new Error('Invalid backup: person createdAt is required');
  if (!isNonEmptyString(o.updatedAt)) throw new Error('Invalid backup: person updatedAt is required');
}

function validateSharedExpense(se: unknown): void {
  if (typeof se !== 'object' || se === null) throw new Error('Invalid backup: sharedExpense must be an object');
  const o = se as Record<string, unknown>;
  if (!isNonEmptyString(o.id)) throw new Error('Invalid backup: sharedExpense id is required');
  if (!isNonEmptyString(o.expenseId)) throw new Error('Invalid backup: sharedExpense expenseId is required');
  if (o.method !== 'equal' && o.method !== 'custom')
    throw new Error("Invalid backup: sharedExpense method must be 'equal' or 'custom'");
  if (!isPositiveInteger(o.totalAmountMinor))
    throw new Error('Invalid backup: sharedExpense totalAmountMinor must be positive integer');
  if (o.payerId !== 'self')
    throw new Error("Invalid backup: sharedExpense payerId must be 'self'");
  if (!Array.isArray(o.participants) || o.participants.length === 0)
    throw new Error('Invalid backup: sharedExpense participants must be a non-empty array');

  let participantSum = 0;
  for (const p of o.participants) {
    if (typeof p !== 'object' || p === null)
      throw new Error('Invalid backup: participant must be an object');
    if (p.type !== 'self' && p.type !== 'person')
      throw new Error("Invalid backup: participant type must be 'self' or 'person'");
    if (!isNonEmptyString(p.participantId))
      throw new Error('Invalid backup: participant participantId is required');
    if (!isNonNegativeInteger(p.shareMinor))
      throw new Error('Invalid backup: participant shareMinor must be non-negative integer');
    participantSum += p.shareMinor;
  }

  if (participantSum !== o.totalAmountMinor) {
    throw new Error(
      `Invalid backup: sharedExpense participants shares sum (${participantSum}) does not match total (${o.totalAmountMinor})`
    );
  }

  if (o.status !== 'active' && o.status !== 'voided')
    throw new Error("Invalid backup: sharedExpense status must be 'active' or 'voided'");
  if (!isPositiveInteger(o.revision))
    throw new Error('Invalid backup: sharedExpense revision must be a positive integer');
  if (!isNonEmptyString(o.createdAt)) throw new Error('Invalid backup: sharedExpense createdAt is required');
  if (!isNonEmptyString(o.updatedAt)) throw new Error('Invalid backup: sharedExpense updatedAt is required');
}

function validateLedgerEntry(le: unknown): void {
  if (typeof le !== 'object' || le === null) throw new Error('Invalid backup: ledgerEntry must be an object');
  const o = le as Record<string, unknown>;
  if (!isNonEmptyString(o.id)) throw new Error('Invalid backup: ledgerEntry id is required');
  if (typeof o.counterparty !== 'object' || o.counterparty === null)
    throw new Error('Invalid backup: ledgerEntry counterparty is required');
  const cp = o.counterparty as Record<string, unknown>;
  if (cp.type !== 'person' && cp.type !== 'legacy_counterparty')
    throw new Error("Invalid backup: counterparty type must be 'person' or 'legacy_counterparty'");
  if (cp.type === 'person' && !isNonEmptyString(cp.personId))
    throw new Error('Invalid backup: counterparty personId is required for person');
  if (cp.type === 'legacy_counterparty' && !isNonEmptyString(cp.counterpartyId))
    throw new Error('Invalid backup: counterparty counterpartyId is required for legacy_counterparty');

  const validEvents = ['loan_opened', 'shared_expense_share', 'repayment_received', 'repayment_sent', 'reversal'];
  if (!validEvents.includes(o.eventType as string))
    throw new Error(`Invalid backup: unknown ledger eventType "${o.eventType}"`);

  const validSources = ['loan', 'shared_expense', 'settlement'];
  if (!validSources.includes(o.sourceType as string))
    throw new Error(`Invalid backup: unknown ledger sourceType "${o.sourceType}"`);

  if (!isNonEmptyString(o.sourceId)) throw new Error('Invalid backup: ledgerEntry sourceId is required');
  if (!isNonNegativeInteger(o.amountMinor))
    throw new Error('Invalid backup: ledgerEntry amountMinor must be non-negative integer');
  if (typeof o.signedDeltaMinor !== 'number' || !Number.isFinite(o.signedDeltaMinor) || !Number.isInteger(o.signedDeltaMinor))
    throw new Error('Invalid backup: ledgerEntry signedDeltaMinor must be integer');
  if (!isNonEmptyString(o.idempotencyKey))
    throw new Error('Invalid backup: ledgerEntry idempotencyKey is required');
  if (!isNonEmptyString(o.createdAt)) throw new Error('Invalid backup: ledgerEntry createdAt is required');
}

function validateSettlement(s: unknown): void {
  if (typeof s !== 'object' || s === null) throw new Error('Invalid backup: settlement must be an object');
  const o = s as Record<string, unknown>;
  if (!isNonEmptyString(o.id)) throw new Error('Invalid backup: settlement id is required');
  if (typeof o.counterparty !== 'object' || o.counterparty === null)
    throw new Error('Invalid backup: settlement counterparty is required');
  if (!isPositiveInteger(o.amountMinor))
    throw new Error('Invalid backup: settlement amountMinor must be positive integer');
  if (o.direction !== 'received' && o.direction !== 'sent')
    throw new Error("Invalid backup: settlement direction must be 'received' or 'sent'");
  if (o.currency !== 'INR')
    throw new Error("Invalid backup: settlement currency must be 'INR'");
  if (!isNonEmptyString(o.date)) throw new Error('Invalid backup: settlement date is required');
  if (!isNonEmptyString(o.createdAt)) throw new Error('Invalid backup: settlement createdAt is required');

  if (Array.isArray(o.allocations) && o.allocations.length > 0) {
    let allocSum = 0;
    for (const alloc of o.allocations) {
      if (typeof alloc !== 'object' || alloc === null)
        throw new Error('Invalid backup: allocation must be an object');
      if (alloc.sourceType !== 'loan' && alloc.sourceType !== 'shared_expense' && alloc.sourceType !== 'general_net')
        throw new Error("Invalid backup: allocation sourceType must be 'loan', 'shared_expense', or 'general_net'");
      if (!isNonEmptyString(alloc.sourceId))
        throw new Error('Invalid backup: allocation sourceId is required');
      if (!isPositiveInteger(alloc.allocatedAmountMinor))
        throw new Error('Invalid backup: allocation allocatedAmountMinor must be positive integer');
      allocSum += alloc.allocatedAmountMinor;
    }
    if (allocSum !== o.amountMinor) {
      throw new Error(
        `Invalid backup: settlement allocations sum (${allocSum}) does not match amountMinor (${o.amountMinor})`
      );
    }
  }
}

function validateLoanMapping(lm: unknown): void {
  if (typeof lm !== 'object' || lm === null) throw new Error('Invalid backup: loanMapping must be an object');
  const o = lm as Record<string, unknown>;
  if (!isNonEmptyString(o.loanId)) throw new Error('Invalid backup: loanMapping loanId is required');
  if (!isNonEmptyString(o.originalPersonName)) throw new Error('Invalid backup: loanMapping originalPersonName is required');
  const validStatuses = ['linked', 'proposed_match', 'provisional', 'ambiguous', 'archived_match'];
  if (!validStatuses.includes(o.status as string))
    throw new Error(`Invalid backup: unknown loanMapping status "${o.status}"`);
  if (o.loanHistoricalStatus !== 'pending' && o.loanHistoricalStatus !== 'settled')
    throw new Error("Invalid backup: loanMapping loanHistoricalStatus must be 'pending' or 'settled'");
  if (!isNonEmptyString(o.createdAt)) throw new Error('Invalid backup: loanMapping createdAt is required');
}

function validateLegacyCounterparty(lc: unknown): void {
  if (typeof lc !== 'object' || lc === null) throw new Error('Invalid backup: legacyCounterparty must be an object');
  const o = lc as Record<string, unknown>;
  if (!isNonEmptyString(o.id)) throw new Error('Invalid backup: legacyCounterparty id is required');
  if (!isNonEmptyString(o.displayName)) throw new Error('Invalid backup: legacyCounterparty displayName is required');
  if (!Array.isArray(o.originalLoanIds)) throw new Error('Invalid backup: legacyCounterparty originalLoanIds must be array');
  if (!isNonEmptyString(o.createdAt)) throw new Error('Invalid backup: legacyCounterparty createdAt is required');
}

function validateFinancialState(fs: unknown): void {
  if (typeof fs !== 'object' || fs === null) throw new Error('Invalid backup: financialState must be an object');
  const o = fs as Record<string, unknown>;
  if (o.version !== 1)
    throw new Error('Invalid backup: financialState version must be 1');
  if (!isNonNegativeInteger(o.commitRevision))
    throw new Error('Invalid backup: financialState commitRevision must be non-negative integer');
  if (typeof o.sharedExpenses !== 'object' || o.sharedExpenses === null)
    throw new Error('Invalid backup: financialState sharedExpenses must be an object');
  for (const se of Object.values(o.sharedExpenses)) validateSharedExpense(se);

  if (!Array.isArray(o.ledgerEntries))
    throw new Error('Invalid backup: financialState ledgerEntries must be an array');
  for (const le of o.ledgerEntries) validateLedgerEntry(le);

  if (!Array.isArray(o.settlements))
    throw new Error('Invalid backup: financialState settlements must be an array');
  for (const s of o.settlements) validateSettlement(s);

  if (typeof o.loanMappings !== 'object' || o.loanMappings === null)
    throw new Error('Invalid backup: financialState loanMappings must be an object');
  for (const lm of Object.values(o.loanMappings)) validateLoanMapping(lm);

  if (typeof o.legacyCounterparties !== 'object' || o.legacyCounterparties === null)
    throw new Error('Invalid backup: financialState legacyCounterparties must be an object');
  for (const lc of Object.values(o.legacyCounterparties)) validateLegacyCounterparty(lc);

  if (!Array.isArray(o.migratedLoanIds))
    throw new Error('Invalid backup: financialState migratedLoanIds must be an array');

  if (!isNonEmptyString(o.updatedAt))
    throw new Error('Invalid backup: financialState updatedAt is required');
}

/**
 * Validates any backup payload (Version 1 or Version 2).
 * Normalizes Version 1 backups with backward-compatible defaults.
 */
export function validateBackup(json: unknown): ValidatedBackup {
  if (typeof json !== 'object' || json === null) throw new Error('Invalid backup: root must be an object');
  const o = json as Record<string, unknown>;

  if (!Array.isArray(o.expenses)) throw new Error('Invalid backup: expenses must be an array');
  if (!Array.isArray(o.loans)) throw new Error('Invalid backup: loans must be an array');

  for (const e of o.expenses) validateExpense(e);
  for (const l of o.loans) validateLoan(l);

  // Categories backward compatibility
  const categories = o.categories === undefined ? [...DEFAULT_CATEGORIES] : o.categories;
  if (!isCategoryList(categories) || categories.length === 0)
    throw new Error('Invalid backup: categories must be a non-empty string array');

  const version = o.version === 2 ? 2 : 1;
  const exportedAt = isNonEmptyString(o.exportedAt) ? o.exportedAt : new Date().toISOString();

  if (version === 2) {
    if (!Array.isArray(o.people)) throw new Error('Invalid backup v2: people must be an array');
    for (const p of o.people) validatePerson(p);

    if (!o.financialState) throw new Error('Invalid backup v2: financialState is required');
    validateFinancialState(o.financialState);

    return {
      version: 2,
      exportedAt,
      people: o.people as Person[],
      expenses: o.expenses as Expense[],
      loans: o.loans as Loan[],
      categories,
      financialState: o.financialState as FinancialState,
      metadata: o.metadata as { lastCommittedRevision?: number; lastCommittedTxId?: string } | undefined,
    };
  }

  // Version 1 backward compatibility: initialize empty people and empty financial state
  const defaultFinancialState: FinancialState = {
    version: 1,
    commitRevision: 0,
    sharedExpenses: {},
    ledgerEntries: [],
    settlements: [],
    loanMappings: {},
    legacyCounterparties: {},
    migratedLoanIds: [],
    updatedAt: exportedAt,
  };

  return {
    version: 1,
    exportedAt,
    people: [],
    expenses: o.expenses as Expense[],
    loans: o.loans as Loan[],
    categories,
    financialState: defaultFinancialState,
  };
}

/**
 * Builds a versioned backup payload.
 * If financialState is provided, returns Version 2.
 * If omitted, returns Version 1 for backward compatibility.
 */
export function buildBackup(
  expenses: Expense[],
  loans: Loan[],
  categories: string[] = [...DEFAULT_CATEGORIES],
  options?: {
    people?: Person[];
    financialState?: FinancialState;
    metadata?: {
      lastCommittedRevision?: number;
      lastCommittedTxId?: string;
    };
  }
): AnyBackup {
  const exportedAt = new Date().toISOString();

  if (options?.financialState) {
    return {
      version: 2,
      exportedAt,
      people: options.people ? [...options.people] : [],
      expenses,
      loans,
      categories: [...categories],
      financialState: options.financialState,
      metadata: options.metadata,
    };
  }

  return {
    version: 1,
    exportedAt,
    expenses,
    loans,
    categories: [...categories],
  };
}

/**
 * Builds an explicit Version 2 backup containing complete people, expenses, loans, and financial state.
 */
export function buildBackupV2(params: {
  expenses: Expense[];
  loans: Loan[];
  categories?: string[];
  people: Person[];
  financialState: FinancialState;
  metadata?: {
    lastCommittedRevision?: number;
    lastCommittedTxId?: string;
  };
}): BackupV2 {
  return {
    version: 2,
    exportedAt: new Date().toISOString(),
    expenses: params.expenses,
    loans: params.loans,
    categories: params.categories ? [...params.categories] : [...DEFAULT_CATEGORIES],
    people: [...params.people],
    financialState: params.financialState,
    metadata: params.metadata,
  };
}

/**
 * All-or-Nothing Recoverable Backup Restoration:
 * 1. Validates all records completely before touching storage.
 * 2. Executes inside the serialized financial mutation queue.
 * 3. Atomic multiSet across primary and backup storage keys.
 * 4. Clears active transaction journal and updates storage metadata.
 * 5. For Version 1 backups, automatically runs legacy loan migration.
 * 6. Never partially writes or leaves inconsistent state.
 */
export async function restoreBackup(backupInput: unknown): Promise<{
  success: boolean;
  version: 1 | 2;
  expenses: Expense[];
  loans: Loan[];
  categories: string[];
  people: Person[];
  financialState: FinancialState;
}> {
  // Step 1: Pre-validation (throws immediately on invalid or corrupt input)
  const validated = validateBackup(backupInput);

  let financialState = validated.financialState;

  // Step 2: Atomic multiSet write in mutation queue
  await runInFinancialMutationQueue(async () => {
    const expensesRaw = JSON.stringify(validated.expenses);
    const loansRaw = JSON.stringify(validated.loans);
    const categoriesRaw = JSON.stringify(validated.categories);
    const peopleRaw = JSON.stringify(validated.people);

    if (validated.version === 1) {
      // Version 1 restore: write base entities, initialize empty people & financial state
      const initialFinRaw = JSON.stringify(financialState);
      const meta = {
        lastCommittedRevision: 0,
        lastCommittedTxId: `restore_v1_${Date.now()}`,
        backupRevision: 0,
        isBackupStale: false,
        recoveryRequired: false,
      };

      await AsyncStorage.multiSet([
        [BACKUP_STORAGE_KEYS.EXPENSES, expensesRaw],
        [BACKUP_STORAGE_KEYS.EXPENSES_BACKUP, expensesRaw],
        [BACKUP_STORAGE_KEYS.LOANS, loansRaw],
        [BACKUP_STORAGE_KEYS.LOANS_BACKUP, loansRaw],
        [BACKUP_STORAGE_KEYS.CATEGORIES, categoriesRaw],
        [BACKUP_STORAGE_KEYS.CATEGORIES_BACKUP, categoriesRaw],
        [BACKUP_STORAGE_KEYS.PEOPLE, peopleRaw],
        [BACKUP_STORAGE_KEYS.PEOPLE_BACKUP, peopleRaw],
        [BACKUP_STORAGE_KEYS.FINANCIAL, initialFinRaw],
        [BACKUP_STORAGE_KEYS.FINANCIAL_BACKUP, initialFinRaw],
        [BACKUP_STORAGE_KEYS.METADATA, JSON.stringify(meta)],
      ]);

      // Safely retire any lingering journal
      await AsyncStorage.removeItem(BACKUP_STORAGE_KEYS.JOURNAL);
    } else {
      // Version 2 restore: restore exact financial state and revision metadata
      const financialRaw = JSON.stringify(financialState);
      const revision = financialState.commitRevision || 1;
      const meta = {
        lastCommittedRevision: revision,
        lastCommittedTxId: validated.metadata?.lastCommittedTxId || `restore_v2_${Date.now()}`,
        backupRevision: revision,
        isBackupStale: false,
        recoveryRequired: false,
      };

      await AsyncStorage.multiSet([
        [BACKUP_STORAGE_KEYS.EXPENSES, expensesRaw],
        [BACKUP_STORAGE_KEYS.EXPENSES_BACKUP, expensesRaw],
        [BACKUP_STORAGE_KEYS.LOANS, loansRaw],
        [BACKUP_STORAGE_KEYS.LOANS_BACKUP, loansRaw],
        [BACKUP_STORAGE_KEYS.CATEGORIES, categoriesRaw],
        [BACKUP_STORAGE_KEYS.CATEGORIES_BACKUP, categoriesRaw],
        [BACKUP_STORAGE_KEYS.PEOPLE, peopleRaw],
        [BACKUP_STORAGE_KEYS.PEOPLE_BACKUP, peopleRaw],
        [BACKUP_STORAGE_KEYS.FINANCIAL, financialRaw],
        [BACKUP_STORAGE_KEYS.FINANCIAL_BACKUP, financialRaw],
        [BACKUP_STORAGE_KEYS.METADATA, JSON.stringify(meta)],
      ]);

      // Safely retire any lingering journal
      await AsyncStorage.removeItem(BACKUP_STORAGE_KEYS.JOURNAL);
    }
  }, true);

  // Step 3: For Version 1, automatically run legacy migration outside the multiSet queue block
  if (validated.version === 1 && validated.loans.length > 0) {
    await migrateLegacyLoans();
    financialState = await loadFinancialState();
  }

  return {
    success: true,
    version: validated.version,
    expenses: validated.expenses,
    loans: validated.loans,
    categories: validated.categories,
    people: validated.people,
    financialState,
  };
}

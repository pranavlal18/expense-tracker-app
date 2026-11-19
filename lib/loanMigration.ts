import AsyncStorage from '@react-native-async-storage/async-storage';
import type { Loan, Person } from '../types/expense';
import type {
  CounterpartyRef,
  CounterpartyResolutionStatus,
  FinancialState,
  LegacyCounterparty,
  LedgerEntry,
  LoanCounterpartyMapping,
  PendingTransaction,
} from '../types/ledger';
import { loadPeople, unarchivePerson } from './people';
import {
  executeFinancialTransaction,
  loadFinancialState,
  recoverFinancialStorage,
  type TransactionResult,
  type FinancialRecoveryResult,
} from './financialStorage';
import { minorUnits } from './expenses';

const LEGACY_LOANS_KEY = '@expense-tracker:loans-v1';

export type MigrationSummary = {
  success: boolean;
  totalLoans: number;
  migratedCount: number;
  skippedCount: number;
  mappings: LoanCounterpartyMapping[];
  txId?: string;
  error?: string;
};

/**
 * Load raw legacy loans from @expense-tracker:loans-v1 without modifying storage.
 */
export async function loadLegacyLoans(): Promise<Loan[]> {
  try {
    const raw = await AsyncStorage.getItem(LEGACY_LOANS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

/**
 * Custom error thrown when a loan amount fails financial integrity constraints.
 */
export class InvalidLoanAmountError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InvalidLoanAmountError';
  }
}

/**
 * Validate that a loan amount is a finite, positive number with safe integer paise representation.
 * Strictly rejects 0, negative values, NaN, and Infinity.
 */
export function isValidLoanAmount(amount: unknown): boolean {
  if (typeof amount !== 'number') return false;
  if (!Number.isFinite(amount)) return false;
  if (isNaN(amount)) return false;
  if (amount <= 0) return false;
  const minor = Math.round(amount * 100);
  if (!Number.isSafeInteger(minor) || minor <= 0) return false;
  return true;
}

/**
 * Validate that a date string has a non-empty, reasonably formatted ISO or YYYY-MM-DD representation.
 */
export function isValidLoanDate(dateStr?: string | null): boolean {
  if (!dateStr || typeof dateStr !== 'string') return false;
  const trimmed = dateStr.trim();
  if (trimmed.length < 10) return false;
  const d = new Date(trimmed);
  return !isNaN(d.getTime());
}

/**
 * Classify a legacy loan's raw person string against the current People registry.
 * 
 * Strict Matching Rules:
 * - proposed_match: exactly 1 active Person match AND 0 archived matches. Does NOT link automatically.
 * - ambiguous: 2+ active People matches OR collision between active and archived people.
 * - archived_match: 0 active matches, 1+ archived People matches.
 * - provisional: 0 matches in the registry.
 */
export function matchLoanToPeople(
  loanPersonName: string,
  people: Person[]
): {
  status: CounterpartyResolutionStatus;
  proposedPersonId?: string;
  candidatePersonIds: string[];
  resolutionNote: string;
} {
  const trimmed = loanPersonName.trim().toLowerCase();
  const allMatches = people.filter(
    (p) => p.name.trim().toLowerCase() === trimmed
  );

  const activeMatches = allMatches.filter((p) => !p.isArchived);
  const archivedMatches = allMatches.filter((p) => p.isArchived === true);

  // If there is an active match AND an archived match with the same normalized name,
  // do NOT silently pick the active one! Mark ambiguous and preserve both candidates.
  if (activeMatches.length > 0 && archivedMatches.length > 0) {
    return {
      status: 'ambiguous',
      candidatePersonIds: allMatches.map((p) => p.id),
      resolutionNote: `Name collision between active and archived people for "${loanPersonName.trim()}"; requires explicit user choice`,
    };
  }

  if (activeMatches.length === 1) {
    return {
      status: 'proposed_match',
      proposedPersonId: activeMatches[0].id,
      candidatePersonIds: [activeMatches[0].id],
      resolutionNote: 'Single active name match found; awaiting user review before linking',
    };
  }

  if (activeMatches.length > 1) {
    return {
      status: 'ambiguous',
      candidatePersonIds: activeMatches.map((p) => p.id),
      resolutionNote: `Found ${activeMatches.length} active people with matching name "${loanPersonName.trim()}"`,
    };
  }

  if (archivedMatches.length > 0) {
    return {
      status: 'archived_match',
      candidatePersonIds: archivedMatches.map((p) => p.id),
      resolutionNote: `Matched ${archivedMatches.length} archived person record(s); awaiting user review`,
    };
  }

  return {
    status: 'provisional',
    candidatePersonIds: [],
    resolutionNote: `No matching person found for "${loanPersonName.trim()}" in registry`,
  };
}

/**
 * Find or create a stable LegacyCounterparty for a given raw counterparty name.
 */
function resolveLegacyCounterparty(
  rawName: string,
  loanId: string,
  currentState: FinancialState,
  accumulatedCounterparties: Map<string, LegacyCounterparty>,
  now: string
): { id: string; record: LegacyCounterparty } {
  const normalized = rawName.trim().toLowerCase();

  // 1. Check accumulated in current migration batch
  for (const record of accumulatedCounterparties.values()) {
    if (record.displayName.trim().toLowerCase() === normalized) {
      if (!record.originalLoanIds.includes(loanId)) {
        record.originalLoanIds.push(loanId);
      }
      return { id: record.id, record };
    }
  }

  // 2. Check existing state on disk
  for (const record of Object.values(currentState.legacyCounterparties)) {
    if (record.displayName.trim().toLowerCase() === normalized) {
      const updated: LegacyCounterparty = {
        ...record,
        originalLoanIds: record.originalLoanIds.includes(loanId)
          ? record.originalLoanIds
          : [...record.originalLoanIds, loanId],
      };
      accumulatedCounterparties.set(record.id, updated);
      return { id: record.id, record: updated };
    }
  }

  // 3. Create new provisional counterparty container
  const slug = rawName
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '_')
    .slice(0, 15);
  const provId = `prov_${slug}_${Math.random().toString(36).substr(2, 6)}`;
  const newRecord: LegacyCounterparty = {
    id: provId,
    displayName: rawName.trim(),
    originalLoanIds: [loanId],
    createdAt: now,
  };
  accumulatedCounterparties.set(provId, newRecord);
  return { id: provId, record: newRecord };
}

/**
 * Migrate legacy loans into the unified People Ledger and FinancialState.
 * 
 * Core Guarantees:
 * 1. Preserves original @expense-tracker:loans-v1 records completely untouched.
 * 2. Emits symmetrical ledger entries:
 *    - loan_opened uses loan.dateGiven.
 *    - repayment_sent / repayment_received uses loan.settledDate (or effectiveDate: null if missing).
 *    - Never uses settlement date as opening date, and never uses opening date as settlement date.
 * 3. Never associates a legacy loan with a Person automatically:
 *    - Proposed matches remain under provisional counterparties with proposedPersonId recorded.
 *    - Active Person balances remain unaffected until explicit user confirmation.
 * 4. Single Recoverable WAL Transaction:
 *    - Loan mappings, ledger entries, and legacy counterparties commit in one transaction.
 *    - Completely idempotent: retries or subsequent calls skip already migrated loans.
 */
export async function migrateLegacyLoans(options?: {
  migrationTxId?: string;
  now?: string;
}): Promise<MigrationSummary> {
  const now = options?.now || new Date().toISOString();
  const txId = options?.migrationTxId || `tx_mig_${Date.now()}_${Math.random().toString(36).substr(2, 6)}`;

  // 1. Load legacy loans, people registry, and existing financial state
  const legacyLoans = await loadLegacyLoans();
  const people = await loadPeople();
  const currentState = await loadFinancialState();

  const migratedSet = new Set(currentState.migratedLoanIds || []);
  const unmigratedLoans = legacyLoans.filter((l) => !migratedSet.has(l.id));

  if (unmigratedLoans.length === 0) {
    return {
      success: true,
      totalLoans: legacyLoans.length,
      migratedCount: 0,
      skippedCount: legacyLoans.length,
      mappings: Object.values(currentState.loanMappings || {}),
    };
  }

  const generatedLedgerEntries: LedgerEntry[] = [];
  const generatedMappings: LoanCounterpartyMapping[] = [];
  const accumulatedCounterparties: Map<string, LegacyCounterparty> = new Map();

  for (const loan of unmigratedLoans) {
    if (!isValidLoanAmount(loan.amount)) {
      throw new InvalidLoanAmountError(
        `Cannot migrate loan "${loan.id}": invalid loan amount (${loan.amount}). Amounts must be finite positive numbers with safe integer paise representation.`
      );
    }
    const rawName = loan.person.trim();
    const amountMinor = minorUnits(loan.amount);

    // Step A: Matching State Machine
    const match = matchLoanToPeople(rawName, people);
    const { id: provId } = resolveLegacyCounterparty(
      rawName,
      loan.id,
      currentState,
      accumulatedCounterparties,
      now
    );

    // CounterpartyRef: starts as legacy_counterparty to protect confirmed Person balances
    const counterpartyRef: CounterpartyRef = {
      type: 'legacy_counterparty',
      counterpartyId: provId,
    };

    // Step B: LoanCounterpartyMapping record
    const mapping: LoanCounterpartyMapping = {
      loanId: loan.id,
      originalPersonName: rawName,
      status: match.status,
      loanHistoricalStatus: loan.status,
      settledDate: loan.settledDate || null,
      proposedPersonId: match.proposedPersonId,
      resolvedPersonId: undefined, // Explicitly undefined until confirmed
      counterpartyId: provId,
      candidatePersonIds: match.candidatePersonIds,
      resolutionNote: match.resolutionNote,
      createdAt: now,
    };
    generatedMappings.push(mapping);

    // Step C: Validate opening date
    const openingDate = isValidLoanDate(loan.dateGiven)
      ? loan.dateGiven
      : now.slice(0, 10);

    // Event 1: loan_opened
    const openingDeltaMinor = loan.type === 'lent' ? amountMinor : -amountMinor;
    const openingEntry: LedgerEntry = {
      id: `ledg_loan_${loan.id}`,
      counterparty: counterpartyRef,
      currency: 'INR',
      eventType: 'loan_opened',
      sourceType: 'loan',
      sourceId: loan.id,
      amountMinor,
      signedDeltaMinor: openingDeltaMinor,
      operationId: `op_mig_${loan.id}`,
      idempotencyKey: `loan:${loan.id}`,
      effectiveDate: openingDate,
      isUndatedLegacySettlement: false,
      createdAt: now,
      note: loan.note,
    };
    generatedLedgerEntries.push(openingEntry);

    // Event 2: Settlement Event (if historical loan status is 'settled')
    if (loan.status === 'settled') {
      const isSettledDateValid = isValidLoanDate(loan.settledDate);
      const settlementEffectiveDate = isSettledDateValid ? (loan.settledDate as string) : null;
      const isUndated = !isSettledDateValid;

      // Lent loan settled -> user received repayment (reduces user receivable)
      // Borrowed loan settled -> user sent repayment (reduces user liability)
      const settlementEventType = loan.type === 'lent' ? 'repayment_received' : 'repayment_sent';
      const settlementDeltaMinor = -openingDeltaMinor;

      const settlementEntry: LedgerEntry = {
        id: `ledg_stl_${loan.id}`,
        counterparty: counterpartyRef,
        currency: 'INR',
        eventType: settlementEventType,
        sourceType: 'loan',
        sourceId: loan.id,
        amountMinor,
        signedDeltaMinor: settlementDeltaMinor,
        operationId: `op_mig_stl_${loan.id}`,
        idempotencyKey: `loan_settle:${loan.id}`,
        effectiveDate: settlementEffectiveDate,
        isUndatedLegacySettlement: isUndated,
        createdAt: now,
        note: loan.note ? `Settled: ${loan.note}` : undefined,
      };
      generatedLedgerEntries.push(settlementEntry);
    }
  }

  // Step D: Write transaction via Write-Ahead Journal
  const tx: PendingTransaction = {
    txId,
    operationId: `op_mig_${Date.now()}`,
    action: 'migrate_legacy_loan',
    status: 'pending',
    payload: {
      ledgerEntries: generatedLedgerEntries,
      loanMappings: generatedMappings,
      legacyCounterparties: Array.from(accumulatedCounterparties.values()),
    },
    createdAt: now,
  };

  const result: TransactionResult = await executeFinancialTransaction(tx);

  if (!result.success) {
    return {
      success: false,
      totalLoans: legacyLoans.length,
      migratedCount: 0,
      skippedCount: migratedSet.size,
      mappings: [],
      txId,
      error: result.error || 'Failed to commit migration transaction',
    };
  }

  return {
    success: true,
    totalLoans: legacyLoans.length,
    migratedCount: unmigratedLoans.length,
    skippedCount: migratedSet.size,
    mappings: generatedMappings,
    txId,
  };
}

/**
 * Confirm and link a legacy loan mapping to a confirmed Person.
 * Called when user explicitly approves a proposed match or resolves an ambiguous match.
 */
export async function confirmLoanMapping(
  loanId: string,
  personId: string,
  options?: {
    now?: string;
    txId?: string;
    operationId?: string;
    allowArchived?: boolean;
    reactivatePerson?: boolean;
  }
): Promise<TransactionResult> {
  const now = options?.now || new Date().toISOString();
  const currentState = await loadFinancialState();

  const mapping = currentState.loanMappings[loanId];
  if (!mapping) {
    throw new Error(`Loan mapping not found for loanId: "${loanId}"`);
  }

  const people = await loadPeople();
  const person = people.find((p) => p.id === personId);
  if (!person) {
    throw new Error(`Cannot link loan to person "${personId}": person not found in registry`);
  }

  if (person.isArchived) {
    if (options?.reactivatePerson) {
      await unarchivePerson(personId);
    } else if (!options?.allowArchived) {
      throw new Error(
        `Cannot link loan to archived person "${person.name}" without explicit confirmation (allowArchived: true)`
      );
    }
  }

  const updatedMapping: LoanCounterpartyMapping = {
    ...mapping,
    status: 'linked',
    resolvedPersonId: personId,
    resolvedAt: now,
  };

  // Re-target ledger entries for this loan to the confirmed Person
  const updatedEntries = currentState.ledgerEntries
    .filter((e) => e.sourceType === 'loan' && e.sourceId === loanId)
    .map((e) => ({
      ...e,
      counterparty: { type: 'person' as const, personId },
    }));

  const txId = options?.txId || `tx_confirm_link_${loanId}`;
  const operationId = options?.operationId || `op_confirm_link_${loanId}`;

  const tx: PendingTransaction = {
    txId,
    operationId,
    action: 'migrate_legacy_loan',
    status: 'pending',
    payload: {
      loanMapping: updatedMapping,
      ledgerEntries: updatedEntries,
    },
    createdAt: now,
  };

  return executeFinancialTransaction(tx);
}

/**
 * Strict Financial System Boot Sequence:
 * 1. Recover financial WAL ahead of reading state (replays pending journal or restores backups).
 * 2. Load and validate financial state (enforcing revision freshness).
 * 3. Run or resume legacy loan migration if unmigrated legacy loans exist.
 * 4. Expose the verified FinancialState ready for unified balance calculation.
 */
export async function initializeFinancialSystem(): Promise<{
  recovery: FinancialRecoveryResult;
  financialState: FinancialState;
  migration: MigrationSummary | null;
}> {
  // 1. Startup crash recovery runs before state is exposed
  const recovery = await recoverFinancialStorage();

  // 2. Load and validate financial state
  let financialState = await loadFinancialState();

  // 3. Run or resume legacy loan migration
  let migration: MigrationSummary | null = null;
  const legacyLoans = await loadLegacyLoans();
  const migratedSet = new Set(financialState.migratedLoanIds || []);
  const unmigrated = legacyLoans.filter((l) => !migratedSet.has(l.id));

  if (unmigrated.length > 0) {
    migration = await migrateLegacyLoans();
    if (migration.success && migration.migratedCount > 0) {
      financialState = await loadFinancialState();
    }
  }

  return {
    recovery,
    financialState,
    migration,
  };
}

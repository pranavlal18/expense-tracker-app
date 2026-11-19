import type { Expense, Loan } from './expense';

/**
 * Discriminated Counterparty Reference.
 * Explicitly separates confirmed Person records from unresolved legacy loan counterparties.
 * Never stores a provisional/legacy ID inside a field that claims to be a Person ID.
 */
export type CounterpartyRef =
  | { type: 'person'; personId: string }
  | { type: 'legacy_counterparty'; counterpartyId: string };

/**
 * Determine if two CounterpartyRef instances point to the exact same counterparty.
 */
export function areSameCounterparty(a: CounterpartyRef, b: CounterpartyRef): boolean {
  if (a.type !== b.type) return false;
  if (a.type === 'person' && b.type === 'person') return a.personId === b.personId;
  if (a.type === 'legacy_counterparty' && b.type === 'legacy_counterparty') {
    return a.counterpartyId === b.counterpartyId;
  }
  return false;
}

/**
 * Split method for allocating shared expenses.
 */
export type SplitMethod = 'equal' | 'custom';

/**
 * Participant allocation within a shared expense.
 * Distinguishes user's personal share ('self') from peer participants ('person').
 */
export type SplitParticipant =
  | {
      type: 'self';
      participantId: 'self';
      shareMinor: number; // In minor integer units (paise for INR)
    }
  | {
      type: 'person';
      participantId: string; // References Person.id
      shareMinor: number; // In minor integer units (paise for INR)
    };

/**
 * Persistent Shared Expense record linked 1-to-1 with an original Expense.
 */
export type SharedExpense = {
  id: string; // e.g. "se_1731950000000_abc"
  expenseId: string; // Exactly 1-to-1 with Expense.id
  method: SplitMethod;
  totalAmountMinor: number; // In paise
  currency: 'INR';
  payerId: 'self'; // Current user paid full bill
  participants: SplitParticipant[];
  status: 'active' | 'voided';
  revision: number; // Starts at 1, increments on edits
  createdAt: string;
  updatedAt: string;
};

/**
 * Types of immutable ledger events.
 */
export type LedgerEventType =
  | 'loan_opened'
  | 'shared_expense_share'
  | 'repayment_received'
  | 'repayment_sent'
  | 'reversal';

/**
 * Unified Ledger Entry representing a financial obligation or transfer.
 * Signed delta convention:
 *   + Positive: Counterparty owes current user (Receivable / Asset)
 *   - Negative: Current user owes counterparty (Payable / Liability)
 */
export type LedgerEntry = {
  id: string; // e.g. "ledg_1731950000000_xyz"
  counterparty: CounterpartyRef;
  currency: 'INR';
  eventType: LedgerEventType;
  sourceType: 'loan' | 'shared_expense' | 'settlement';
  sourceId: string; // loan.id | sharedExpense.id | settlement.id
  amountMinor: number; // Absolute amount in minor units
  signedDeltaMinor: number; // Signed delta in minor units (+ or -)
  operationId: string; // Stable client request / operation ID
  idempotencyKey: string; // Unique deduplication key
  reversesEntryId?: string; // Set when this entry compensates a prior entry
  effectiveDate: string | null; // ISO date string, or null for undated legacy settlements
  isUndatedLegacySettlement?: boolean; // True if settled prior to migration without recorded date
  createdAt: string;
  note?: string;
};

/**
 * Direction of actual cash repayments.
 */
export type SettlementDirection = 'received' | 'sent';

/**
 * Explicit allocation of a settlement payment against a specific underlying obligation.
 */
export type SettlementAllocation = {
  sourceType: 'loan' | 'shared_expense' | 'general_net';
  sourceId: string; // loan.id | sharedExpense.id | 'general_net'
  allocatedAmountMinor: number; // in paise
};

/**
 * Real settlement / cash repayment transfer between user and counterparty.
 */
export type Settlement = {
  id: string; // e.g. "stl_1731950000000_123"
  counterparty: CounterpartyRef;
  amountMinor: number; // In paise
  direction: SettlementDirection; // 'received' = person paid user; 'sent' = user paid person
  currency: 'INR';
  date: string;
  note?: string;
  allocations?: SettlementAllocation[]; // Breakdown against underlying obligations
  createdAt: string;
  linkedLoanId?: string; // Present if settling a specific legacy loan
};

/**
 * Resolution status of a legacy loan's raw string counterparty.
 */
export type CounterpartyResolutionStatus =
  | 'linked' // Confirmed match with a Person.id
  | 'proposed_match' // Single unique name match awaiting user confirmation before linking
  | 'provisional' // Preserved under a dedicated Legacy Counterparty ID
  | 'ambiguous' // Multiple matching People names; awaiting user choice
  | 'archived_match'; // Matched an archived Person; awaiting user confirmation

/**
 * Traceable mapping record connecting a legacy loan to its resolved counterparty.
 * Separates identity resolution from historical loan status.
 */
export type LoanCounterpartyMapping = {
  loanId: string;
  originalPersonName: string;
  status: CounterpartyResolutionStatus; // Identity resolution status
  loanHistoricalStatus: 'pending' | 'settled'; // Historical status of the loan
  settledDate?: string | null; // Historical settlement date if recorded, null/undefined otherwise
  resolvedPersonId?: string; // Populated only when status === 'linked'
  proposedPersonId?: string; // Populated when status === 'proposed_match' awaiting user review
  counterpartyId?: string; // LegacyCounterparty ID when provisional, proposed_match, ambiguous, or archived_match
  candidatePersonIds?: string[]; // Candidate Person IDs if ambiguous or archived
  resolutionNote?: string;
  resolvedAt?: string;
  createdAt: string;
};

/**
 * Provisional legacy counterparty container.
 * Keeps unlinked loans visible and accounted for without inventing fake people.
 */
export type LegacyCounterparty = {
  id: string; // e.g. "prov_1731950000000_123"
  displayName: string;
  originalLoanIds: string[];
  createdAt: string;
};

/**
 * Supported actions recorded in the Write-Ahead Transaction Journal.
 */
export type JournalAction =
  | 'create_expense_with_split'
  | 'update_expense_split'
  | 'void_split_only'
  | 'delete_expense_and_split'
  | 'record_settlement'
  | 'migrate_legacy_loan';

/**
 * Pending transaction record stored in @expense-tracker:tx-journal-v1.
 */
export type PendingTransaction = {
  txId: string; // Stable clientRequestId / transaction ID
  operationId?: string; // Stable client operation ID (defaults to txId if omitted)
  action: JournalAction;
  status: 'pending' | 'committed';
  payload: {
    expense?: Expense;
    sharedExpense?: SharedExpense;
    ledgerEntries: LedgerEntry[];
    settlement?: Settlement;
    loanMapping?: LoanCounterpartyMapping;
    loanMappings?: LoanCounterpartyMapping[];
    legacyCounterparty?: LegacyCounterparty;
    legacyCounterparties?: LegacyCounterparty[];
    deleteExpenseId?: string;
    voidSharedExpenseId?: string;
    expectedRevision?: number;
  };
  createdAt: string;
};

/**
 * Canonical aggregate state stored in @expense-tracker:financial-v1.
 */
export type FinancialState = {
  version: 1;
  commitRevision?: number; // Monotonically increasing durable commit revision counter
  sharedExpenses: Record<string, SharedExpense>; // Keyed by expenseId
  ledgerEntries: LedgerEntry[];
  settlements: Settlement[];
  loanMappings: Record<string, LoanCounterpartyMapping>; // Keyed by loanId
  legacyCounterparties: Record<string, LegacyCounterparty>; // Keyed by counterpartyId
  migratedLoanIds: string[];
  updatedAt: string;
};

import type { Loan } from '../types/expense';
import {
  areSameCounterparty,
  type CounterpartyRef,
  type LedgerEntry,
  type LedgerEventType,
  type Settlement,
  type SettlementDirection,
  type SharedExpense,
  type SplitParticipant,
} from '../types/ledger';
import { minorUnits, rupees } from './expenses';

/**
 * Calculate the net balance in minor units (paise) for a specific counterparty.
 * Positive (>0): Counterparty owes current user (Asset / Receivable)
 * Negative (<0): Current user owes counterparty (Liability / Payable)
 * Zero (===0): Balanced / Settled
 */
export function calculateNetBalance(
  entries: LedgerEntry[],
  target: CounterpartyRef,
  currency = 'INR'
): number {
  return entries
    .filter(
      (entry) =>
        entry.currency === currency && areSameCounterparty(entry.counterparty, target)
    )
    .reduce((sum, entry) => sum + entry.signedDeltaMinor, 0);
}

/**
 * Human-readable breakdown of a counterparty's net financial obligation.
 */
export function describeNetBalance(netMinor: number): {
  type: 'receivable' | 'payable' | 'settled';
  amountMinor: number;
  amountRupees: number;
  label: string;
} {
  if (netMinor > 0) {
    return {
      type: 'receivable',
      amountMinor: netMinor,
      amountRupees: rupees(netMinor),
      label: 'Owes you',
    };
  }
  if (netMinor < 0) {
    const absMinor = Math.abs(netMinor);
    return {
      type: 'payable',
      amountMinor: absMinor,
      amountRupees: rupees(absMinor),
      label: 'You owe',
    };
  }
  return {
    type: 'settled',
    amountMinor: 0,
    amountRupees: 0,
    label: 'Settled',
  };
}

/**
 * Generate immutable ledger entries from an active shared expense.
 * Invariant: Current user's ('self') share NEVER generates a receivable from themselves.
 */
export function generateSharedExpenseLedgerEntries(
  sharedExpense: SharedExpense,
  effectiveDate: string | null,
  operationId: string
): LedgerEntry[] {
  if (sharedExpense.status !== 'active') {
    return [];
  }

  const entries: LedgerEntry[] = [];
  const now = new Date().toISOString();

  for (const p of sharedExpense.participants) {
    // Current user's personal share does not create an obligation against anyone
    if (p.type === 'self' || p.participantId === 'self') {
      continue;
    }

    // Peer participant owes user their allocated share
    entries.push({
      id: `ledg_${Date.now()}_${Math.random().toString(36).substr(2, 7)}`,
      counterparty: { type: 'person', personId: p.participantId },
      currency: sharedExpense.currency,
      eventType: 'shared_expense_share',
      sourceType: 'shared_expense',
      sourceId: sharedExpense.id,
      amountMinor: p.shareMinor,
      signedDeltaMinor: p.shareMinor, // + Increases receivable (they owe user)
      operationId,
      idempotencyKey: `se:${sharedExpense.id}:${p.participantId}:rev${sharedExpense.revision}`,
      effectiveDate,
      createdAt: now,
    });
  }

  return entries;
}

/**
 * Generate compensating reversal ledger entries for all active entries of a source.
 * Invariant: Reversing an entry creates an exact opposite signed delta (-delta).
 */
export function generateCompensatingReversals(
  priorEntries: LedgerEntry[],
  operationId: string
): LedgerEntry[] {
  const reversals: LedgerEntry[] = [];
  const now = new Date().toISOString();

  // Filter out any entries that are themselves reversals, or have already been reversed
  const reversedEntryIds = new Set(
    priorEntries
      .filter((e) => e.eventType === 'reversal' && e.reversesEntryId)
      .map((e) => e.reversesEntryId as string)
  );

  const activeOriginals = priorEntries.filter(
    (e) => e.eventType !== 'reversal' && !reversedEntryIds.has(e.id)
  );

  for (const prior of activeOriginals) {
    reversals.push({
      id: `ledg_rev_${Date.now()}_${Math.random().toString(36).substr(2, 7)}`,
      counterparty: prior.counterparty,
      currency: prior.currency,
      eventType: 'reversal',
      sourceType: prior.sourceType,
      sourceId: prior.sourceId,
      amountMinor: prior.amountMinor,
      signedDeltaMinor: -prior.signedDeltaMinor, // Exact mirror opposite
      operationId,
      idempotencyKey: `rev:${prior.id}`,
      reversesEntryId: prior.id,
      effectiveDate: prior.effectiveDate,
      createdAt: now,
      note: `Reversal of ${prior.eventType} (${prior.id})`,
    });
  }

  return reversals;
}

/**
 * Generate ledger entry for an actual cash repayment transfer.
 */
export function generateSettlementLedgerEntry(
  settlement: Settlement,
  operationId: string
): LedgerEntry {
  const now = new Date().toISOString();

  // If person paid user: reduces receivable (negative delta)
  // If user paid person: reduces payable / increases asset (positive delta)
  const isReceived = settlement.direction === 'received';
  const signedDeltaMinor = isReceived
    ? -settlement.amountMinor
    : settlement.amountMinor;

  const eventType: LedgerEventType = isReceived
    ? 'repayment_received'
    : 'repayment_sent';

  return {
    id: `ledg_stl_${Date.now()}_${Math.random().toString(36).substr(2, 7)}`,
    counterparty: settlement.counterparty,
    currency: settlement.currency,
    eventType,
    sourceType: 'settlement',
    sourceId: settlement.id,
    amountMinor: settlement.amountMinor,
    signedDeltaMinor,
    operationId,
    idempotencyKey: `stl:${settlement.id}`,
    effectiveDate: settlement.date,
    createdAt: now,
    note: settlement.note,
  };
}

/**
 * Generate a loan_opened ledger entry for a legacy or new Loan.
 */
export function generateLoanOpenedLedgerEntry(
  loan: Loan,
  counterparty: CounterpartyRef,
  operationId: string
): LedgerEntry {
  const amountMinor = minorUnits(loan.amount);
  const now = new Date().toISOString();

  // Lent: User gave money to person -> person owes user (+delta)
  // Borrowed: User took money from person -> user owes person (-delta)
  const signedDeltaMinor = loan.type === 'lent' ? amountMinor : -amountMinor;

  return {
    id: `ledg_loan_${Date.now()}_${Math.random().toString(36).substr(2, 7)}`,
    counterparty,
    currency: 'INR',
    eventType: 'loan_opened',
    sourceType: 'loan',
    sourceId: loan.id,
    amountMinor,
    signedDeltaMinor,
    operationId,
    idempotencyKey: `loan:${loan.id}`,
    effectiveDate: loan.dateGiven,
    createdAt: now,
    note: loan.note,
  };
}

/**
 * Validate a proposed settlement against the current net position.
 * Detects overpayments without silently clamping.
 */
export function validateSettlementInput(
  currentNetMinor: number,
  settlementAmountMinor: number,
  direction: SettlementDirection
): {
  valid: boolean;
  isOverpayment: boolean;
  error?: string;
  warning?: string;
} {
  if (
    typeof settlementAmountMinor !== 'number' ||
    !Number.isFinite(settlementAmountMinor) ||
    !Number.isInteger(settlementAmountMinor) ||
    settlementAmountMinor <= 0
  ) {
    return {
      valid: false,
      isOverpayment: false,
      error: 'Settlement amount must be a positive integer in minor units (paise).',
    };
  }

  if (direction === 'received') {
    // Person is paying user. Expected: currentNetMinor > 0 (they owe user).
    if (currentNetMinor <= 0) {
      return {
        valid: true,
        isOverpayment: true,
        warning:
          'Counterparty does not currently owe you money. Recording this repayment will create a payable obligation to them.',
      };
    }
    if (settlementAmountMinor > currentNetMinor) {
      return {
        valid: true,
        isOverpayment: true,
        warning: `Repayment amount (₹${rupees(
          settlementAmountMinor
        )}) exceeds outstanding receivable (₹${rupees(
          currentNetMinor
        )}). Excess will be credited to them.`,
      };
    }
  } else {
    // User is paying person. Expected: currentNetMinor < 0 (user owes them).
    const debtMinor = Math.abs(currentNetMinor);
    if (currentNetMinor >= 0) {
      return {
        valid: true,
        isOverpayment: true,
        warning:
          'You do not currently owe counterparty money. Recording this payment will create a receivable obligation from them.',
      };
    }
    if (settlementAmountMinor > debtMinor) {
      return {
        valid: true,
        isOverpayment: true,
        warning: `Payment amount (₹${rupees(
          settlementAmountMinor
        )}) exceeds outstanding debt (₹${rupees(
          debtMinor
        )}). Excess will be recorded as an advance.`,
      };
    }
  }

  return { valid: true, isOverpayment: false };
}

/**
 * Construct equal split participants with deterministic payer-remainder assignment.
 */
export function buildEqualSplitParticipants(
  totalMinor: number,
  participantPersonIds: string[],
  payerId: 'self' = 'self'
): SplitParticipant[] {
  if (totalMinor <= 0 || !Number.isInteger(totalMinor)) {
    throw new Error('Total amount must be a positive integer in minor units.');
  }

  // Deduplicate person IDs
  const uniquePersonIds = Array.from(new Set(participantPersonIds));

  // Total count includes 'self'
  const totalCount = uniquePersonIds.length + 1;
  const baseShare = Math.floor(totalMinor / totalCount);
  const remainder = totalMinor % totalCount;

  // Invariant: Payer ('self') receives the remainder
  const selfShare = baseShare + remainder;

  const participants: SplitParticipant[] = [
    {
      type: 'self',
      participantId: 'self',
      shareMinor: selfShare,
    },
  ];

  for (const personId of uniquePersonIds) {
    participants.push({
      type: 'person',
      participantId: personId,
      shareMinor: baseShare,
    });
  }

  // Verify financial invariant: sum of shares strictly equals total
  const sum = participants.reduce((acc, p) => acc + p.shareMinor, 0);
  if (sum !== totalMinor) {
    throw new Error(`Equal split calculation invariant violated: sum (${sum}) !== total (${totalMinor})`);
  }

  return participants;
}

/**
 * Validate and construct custom split participants.
 */
export function buildCustomSplitParticipants(
  totalMinor: number,
  allocations: { participantId: string | 'self'; shareMinor: number }[]
): SplitParticipant[] {
  if (totalMinor <= 0 || !Number.isInteger(totalMinor)) {
    throw new Error('Total amount must be a positive integer in minor units.');
  }

  const ids = allocations.map((a) => a.participantId);
  const hasDuplicate = ids.some((id, idx) => ids.indexOf(id) !== idx);
  if (hasDuplicate) {
    throw new Error('Duplicate participant in custom split allocation.');
  }

  let allocatedSum = 0;
  const participants: SplitParticipant[] = [];

  for (const a of allocations) {
    if (
      typeof a.shareMinor !== 'number' ||
      !Number.isFinite(a.shareMinor) ||
      !Number.isInteger(a.shareMinor) ||
      a.shareMinor < 0
    ) {
      throw new Error(`Invalid share amount for participant ${a.participantId}: must be non-negative integer minor units.`);
    }

    allocatedSum += a.shareMinor;

    if (a.participantId === 'self') {
      participants.push({
        type: 'self',
        participantId: 'self',
        shareMinor: a.shareMinor,
      });
    } else {
      participants.push({
        type: 'person',
        participantId: a.participantId,
        shareMinor: a.shareMinor,
      });
    }
  }

  if (allocatedSum !== totalMinor) {
    throw new Error(
      `Custom allocations sum (₹${rupees(allocatedSum)}) does not match total bill (₹${rupees(totalMinor)})`
    );
  }

  // Ensure 'self' is included
  const hasSelf = participants.some((p) => p.type === 'self');
  if (!hasSelf) {
    throw new Error("Custom split allocation must include user's personal share ('self').");
  }

  return participants;
}

/**
 * Summary of a source obligation (loan or shared expense share) reconciled against settlements.
 */
export type ObligationSummary = {
  sourceId: string;
  sourceType: 'loan' | 'shared_expense';
  originalAmountMinor: number;
  settledAmountMinor: number;
  remainingAmountMinor: number;
  direction: 'counterparty_owes_user' | 'user_owes_counterparty';
  isFullySettled: boolean;
};

/**
 * Reconcile underlying source obligations against settlements.
 * Supports explicit settlement allocations as well as deterministic FIFO offset for unallocated payments.
 * Preserves source transaction integrity and allows determination of remaining amounts after partial settlements.
 */
export function reconcileObligationBalances(
  obligations: {
    sourceId: string;
    sourceType: 'loan' | 'shared_expense';
    amountMinor: number;
    direction: 'counterparty_owes_user' | 'user_owes_counterparty';
    date: string | null;
  }[],
  settlements: Settlement[]
): ObligationSummary[] {
  // Sort obligations chronologically, placing undated obligations last
  const sortedObligations = [...obligations].sort((a, b) => {
    if (!a.date && !b.date) return 0;
    if (!a.date) return 1;
    if (!b.date) return -1;
    return a.date.localeCompare(b.date);
  });

  const summaries: Map<string, ObligationSummary> = new Map();
  for (const o of sortedObligations) {
    summaries.set(o.sourceId, {
      sourceId: o.sourceId,
      sourceType: o.sourceType,
      originalAmountMinor: o.amountMinor,
      settledAmountMinor: 0,
      remainingAmountMinor: o.amountMinor,
      direction: o.direction,
      isFullySettled: o.amountMinor === 0,
    });
  }

  for (const stl of settlements) {
    if (stl.allocations && stl.allocations.length > 0) {
      // 1. Explicit allocations take precedence
      for (const alloc of stl.allocations) {
        const item = summaries.get(alloc.sourceId) || summaries.get(`se_${alloc.sourceId}`);
        if (item) {
          item.settledAmountMinor += alloc.allocatedAmountMinor;
          item.remainingAmountMinor = Math.max(
            0,
            item.originalAmountMinor - item.settledAmountMinor
          );
          item.isFullySettled = item.remainingAmountMinor === 0;
        }
      }
    } else if (stl.linkedLoanId) {
      // 2. Targeted settlement for a specific linked loan
      const item = summaries.get(stl.linkedLoanId);
      if (item) {
        const allocation = Math.min(item.remainingAmountMinor, stl.amountMinor);
        item.settledAmountMinor += allocation;
        item.remainingAmountMinor = Math.max(
          0,
          item.originalAmountMinor - item.settledAmountMinor
        );
        item.isFullySettled = item.remainingAmountMinor === 0;
      }
    } else {
      // 3. Default FIFO allocation across open obligations matching direction
      // 'sent' (user paid) offsets 'user_owes_counterparty'
      // 'received' (counterparty paid) offsets 'counterparty_owes_user'
      const targetDirection =
        stl.direction === 'sent'
          ? 'user_owes_counterparty'
          : 'counterparty_owes_user';

      let unappliedMinor = stl.amountMinor;

      for (const item of summaries.values()) {
        if (unappliedMinor <= 0) break;
        if (item.direction === targetDirection && item.remainingAmountMinor > 0) {
          const allocation = Math.min(item.remainingAmountMinor, unappliedMinor);
          item.settledAmountMinor += allocation;
          item.remainingAmountMinor = Math.max(
            0,
            item.originalAmountMinor - item.settledAmountMinor
          );
          item.isFullySettled = item.remainingAmountMinor === 0;
          unappliedMinor -= allocation;
        }
      }
    }
  }

  return Array.from(summaries.values());
}

/**
 * Safely format or extract month key from a potentially null effectiveDate.
 * Returns null if effectiveDate is null or undefined (e.g. undated legacy settlements).
 */
export function getLedgerEntryMonthKey(entry: LedgerEntry): string | null {
  if (!entry.effectiveDate) return null;
  return entry.effectiveDate.length >= 7 ? entry.effectiveDate.slice(0, 7) : null;
}

/**
 * Safely compare two ledger entries for chronological sorting, placing undated entries last.
 */
export function compareLedgerEntriesChronological(a: LedgerEntry, b: LedgerEntry): number {
  if (!a.effectiveDate && !b.effectiveDate) {
    return a.createdAt.localeCompare(b.createdAt);
  }
  if (!a.effectiveDate) return 1;
  if (!b.effectiveDate) return -1;
  const dateDiff = a.effectiveDate.localeCompare(b.effectiveDate);
  if (dateDiff !== 0) return dateDiff;
  return a.createdAt.localeCompare(b.createdAt);
}

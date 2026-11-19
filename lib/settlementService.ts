import {
  executeFinancialTransaction,
  loadFinancialState,
  type TransactionResult,
} from './financialStorage';
import {
  generateSettlementLedgerEntry,
  reconcileObligationBalances,
  type ObligationSummary,
} from './ledger';
import type {
  CounterpartyRef,
  FinancialState,
  PendingTransaction,
  Settlement,
  SettlementAllocation,
  SettlementDirection,
} from '../types/ledger';

export type RecordSettlementParams = {
  counterparty: CounterpartyRef;
  amountMinor: number; // in paise
  direction: SettlementDirection; // 'received' = person paid user; 'sent' = user paid person
  date: string; // ISO date string
  note?: string;
  allocations?: SettlementAllocation[];
  linkedLoanId?: string;
  txId?: string;
  operationId?: string;
  settlementId?: string;
  now?: string;
};

/**
 * Record a genuine cash settlement / repayment transfer via the Write-Ahead Transaction Journal.
 * 
 * Invariants:
 * 1. Settlement amount must be a positive integer in minor units (paise).
 * 2. If explicit source allocations are provided, sum of allocations must strictly equal amountMinor.
 * 3. Never creates synthetic settlements: records only genuine cash transfers.
 * 4. Preserves all source obligations intact on the ledger while updating net balance.
 */
export async function recordSettlement(
  params: RecordSettlementParams
): Promise<TransactionResult> {
  const {
    counterparty,
    amountMinor,
    direction,
    date,
    note,
    allocations,
    linkedLoanId,
  } = params;

  if (
    !counterparty ||
    (counterparty.type !== 'person' && counterparty.type !== 'legacy_counterparty')
  ) {
    throw new Error('Valid counterparty reference (person or legacy_counterparty) is required.');
  }
  if (counterparty.type === 'person' && (!counterparty.personId || typeof counterparty.personId !== 'string')) {
    throw new Error('Valid personId is required for person counterparty.');
  }
  if (
    counterparty.type === 'legacy_counterparty' &&
    (!counterparty.counterpartyId || typeof counterparty.counterpartyId !== 'string')
  ) {
    throw new Error('Valid counterpartyId is required for legacy counterparty.');
  }

  if (
    typeof amountMinor !== 'number' ||
    !Number.isFinite(amountMinor) ||
    !Number.isInteger(amountMinor) ||
    amountMinor <= 0
  ) {
    throw new Error('Settlement amount must be a positive integer in minor units (paise).');
  }

  // If allocations provided, sum must match amountMinor exactly and sources must be valid
  if (allocations && allocations.length > 0) {
    let allocatedSum = 0;
    for (const alloc of allocations) {
      if (!alloc.sourceId || typeof alloc.sourceId !== 'string' || alloc.sourceId.trim().length === 0) {
        throw new Error('Settlement allocation must specify a valid sourceId.');
      }
      if (
        alloc.sourceType !== 'loan' &&
        alloc.sourceType !== 'shared_expense' &&
        alloc.sourceType !== 'general_net'
      ) {
        throw new Error(
          `Invalid sourceType "${alloc.sourceType}" for allocation ${alloc.sourceId}: must be loan, shared_expense, or general_net.`
        );
      }
      if (
        typeof alloc.allocatedAmountMinor !== 'number' ||
        !Number.isFinite(alloc.allocatedAmountMinor) ||
        !Number.isInteger(alloc.allocatedAmountMinor) ||
        alloc.allocatedAmountMinor <= 0
      ) {
        throw new Error(
          `Invalid allocation amount (${alloc.allocatedAmountMinor}) for source ${alloc.sourceId}: must be positive integer minor units.`
        );
      }
      allocatedSum += alloc.allocatedAmountMinor;
    }

    if (allocatedSum !== amountMinor) {
      throw new Error(
        `Settlement allocations sum (${allocatedSum} paise) does not match total settlement amount (${amountMinor} paise).`
      );
    }
  }

  const now = params.now || new Date().toISOString();
  const stableId =
    params.settlementId ||
    (params.txId
      ? `stl_${params.txId.replace(/^tx_/, '')}`
      : `stl_${Date.now()}_${Math.random().toString(36).substr(2, 7)}`);
  const txId = params.txId || `tx_${stableId}`;
  const operationId = params.operationId || `op_${stableId}`;

  const settlement: Settlement = {
    id: stableId,
    counterparty,
    amountMinor,
    direction,
    currency: 'INR',
    date,
    note,
    allocations,
    linkedLoanId,
    createdAt: now,
  };

  const ledgerEntry = generateSettlementLedgerEntry(settlement, operationId);

  const tx: PendingTransaction = {
    txId,
    operationId,
    action: 'record_settlement',
    status: 'pending',
    payload: {
      settlement,
      ledgerEntries: [ledgerEntry],
    },
    createdAt: now,
  };

  return executeFinancialTransaction(tx);
}

/**
 * Get all underlying source obligations for a specific counterparty, reconciled against settlements.
 */
export function getReconciledObligations(
  counterparty: CounterpartyRef,
  state: FinancialState
): ObligationSummary[] {
  // Collect all active primary obligations for this counterparty
  const primaryObligations: {
    sourceId: string;
    sourceType: 'loan' | 'shared_expense';
    amountMinor: number;
    direction: 'counterparty_owes_user' | 'user_owes_counterparty';
    date: string | null;
  }[] = [];

  // Filter ledger entries for this counterparty that are original obligations
  // (loan_opened or shared_expense_share)
  const isMatch = (ref: CounterpartyRef) => {
    if (ref.type !== counterparty.type) return false;
    if (ref.type === 'person' && counterparty.type === 'person') {
      return ref.personId === counterparty.personId;
    }
    if (ref.type === 'legacy_counterparty' && counterparty.type === 'legacy_counterparty') {
      return ref.counterpartyId === counterparty.counterpartyId;
    }
    return false;
  };

  // Find active shared expenses where this person has a share
  if (counterparty.type === 'person') {
    for (const se of Object.values(state.sharedExpenses)) {
      if (se.status === 'active') {
        const participant = se.participants.find(
          (p) => p.type === 'person' && p.participantId === counterparty.personId
        );
        if (participant) {
          primaryObligations.push({
            sourceId: se.id,
            sourceType: 'shared_expense',
            amountMinor: participant.shareMinor,
            direction: 'counterparty_owes_user',
            date: se.createdAt,
          });
        }
      }
    }
  }

  // Find loans on the ledger
  const loanEntries = state.ledgerEntries.filter(
    (e) => isMatch(e.counterparty) && e.sourceType === 'loan' && e.eventType === 'loan_opened'
  );

  for (const le of loanEntries) {
    primaryObligations.push({
      sourceId: le.sourceId,
      sourceType: 'loan',
      amountMinor: le.amountMinor,
      direction:
        le.signedDeltaMinor > 0 ? 'counterparty_owes_user' : 'user_owes_counterparty',
      date: le.effectiveDate,
    });
  }

  // Filter settlements for this counterparty, and incorporate loan repayment events from the ledger
  const settlements: Settlement[] = [
    ...state.settlements.filter((s) => isMatch(s.counterparty)),
  ];
  const existingSettlementLoanIds = new Set(
    settlements.map((s) => s.linkedLoanId).filter(Boolean)
  );

  for (const le of state.ledgerEntries) {
    if (
      isMatch(le.counterparty) &&
      le.sourceType === 'loan' &&
      (le.eventType === 'repayment_received' || le.eventType === 'repayment_sent') &&
      !existingSettlementLoanIds.has(le.sourceId)
    ) {
      settlements.push({
        id: le.id,
        counterparty: le.counterparty,
        amountMinor: le.amountMinor,
        direction: le.eventType === 'repayment_received' ? 'received' : 'sent',
        currency: 'INR',
        date: le.effectiveDate || le.createdAt,
        linkedLoanId: le.sourceId,
        createdAt: le.createdAt,
      });
      existingSettlementLoanIds.add(le.sourceId);
    }
  }

  return reconcileObligationBalances(primaryObligations, settlements);
}

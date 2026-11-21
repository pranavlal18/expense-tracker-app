import { buildUnifiedDues, matchPeopleByName } from '../lib/dues';
import type { LedgerEntry, LoanCounterpartyMapping, LegacyCounterparty } from '../types/ledger';
import type { Person } from '../types/expense';

const person: Person = {
  id: 'pers_1', name: 'Riya', phoneNumbers: [], source: 'manual',
  createdAt: '2026-01-01T12:00:00.000Z', updatedAt: '2026-01-01T12:00:00.000Z', isArchived: false,
} as Person;

function entry(id: string, counterparty: LedgerEntry['counterparty'], delta: number): LedgerEntry {
  return {
    id, counterparty, currency: 'INR', eventType: 'loan_opened', sourceType: 'loan',
    sourceId: id, amountMinor: Math.abs(delta), signedDeltaMinor: delta,
    operationId: id, idempotencyKey: id, effectiveDate: '2026-11-01T12:00:00.000Z',
    createdAt: '2026-11-01T12:00:00.000Z',
  };
}

describe('buildUnifiedDues', () => {
  test('shows a ledger receivable as To Get even when legacy loans are empty', () => {
    const result = buildUnifiedDues(
      [entry('e1', { type: 'person', personId: 'pers_1' }, 50000)],
      [person], {}, {},
    );
    expect(result.toGet).toHaveLength(1);
    expect(result.toGet[0].name).toBe('Riya');
    expect(result.toGet[0].amountMinor).toBe(50000);
    expect(result.toPay).toHaveLength(0);
  });

  test('splits positive and negative counterparty nets into the right sections', () => {
    const result = buildUnifiedDues(
      [
        entry('e1', { type: 'person', personId: 'pers_1' }, 50000),
        entry('e2', { type: 'legacy_counterparty', counterpartyId: 'prov_1' }, -120000),
      ],
      [person], {},
      { prov_1: { id: 'prov_1', displayName: 'Kabir', originalLoanIds: [], createdAt: '' } as LegacyCounterparty },
    );
    expect(result.toGet[0].name).toBe('Riya');
    expect(result.toPay[0].name).toBe('Kabir');
    expect(result.toPay[0].amountMinor).toBe(120000);
  });

  test('uses the loan mapping name when no legacy counterparty record exists', () => {
    const result = buildUnifiedDues(
      [entry('e1', { type: 'legacy_counterparty', counterpartyId: 'prov_2' }, 7000)],
      [],
      { loan_1: { loanId: 'loan_1', originalPersonName: 'Aman', counterpartyId: 'prov_2' } as LoanCounterpartyMapping },
      {},
    );
    expect(result.toGet[0].name).toBe('Aman');
  });
});

describe('matchPeopleByName', () => {
  test('filters case-insensitively by name', () => {
    const other = { ...person, id: 'pers_2', name: 'Kabir' } as Person;
    expect(matchPeopleByName([person, other], 'ri').map(p => p.name)).toEqual(['Riya']);
    expect(matchPeopleByName([person, other], 'KA').map(p => p.name)).toEqual(['Kabir']);
  });
});

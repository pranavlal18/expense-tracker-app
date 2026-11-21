import type { Person } from '../types/expense';
import type {
  CounterpartyRef,
  LedgerEntry,
  LegacyCounterparty,
  LoanCounterpartyMapping,
} from '../types/ledger';

export type DueRow = {
  key: string;
  name: string;
  amountMinor: number;
  counterparty: CounterpartyRef;
};

function keyOf(ref: CounterpartyRef): string {
  return ref.type === 'person' ? `person:${ref.personId}` : `legacy:${ref.counterpartyId}`;
}

export function buildUnifiedDues(
  entries: LedgerEntry[],
  people: Person[],
  mappings: Record<string, LoanCounterpartyMapping>,
  legacyCounterparties: Record<string, LegacyCounterparty>,
): { toGet: DueRow[]; toPay: DueRow[] } {
  const totals = new Map<string, { ref: CounterpartyRef; amount: number }>();
  for (const entry of entries) {
    const key = keyOf(entry.counterparty);
    const current = totals.get(key) ?? { ref: entry.counterparty, amount: 0 };
    current.amount += entry.signedDeltaMinor;
    totals.set(key, current);
  }

  const nameFor = (ref: CounterpartyRef): string => {
    if (ref.type === 'person') {
      return people.find((p) => p.id === ref.personId)?.name ?? 'Unknown person';
    }
    const legacy = legacyCounterparties[ref.counterpartyId];
    if (legacy?.displayName) return legacy.displayName;
    const mapping = Object.values(mappings).find((m) => m.counterpartyId === ref.counterpartyId);
    return mapping?.originalPersonName ?? 'Legacy contact';
  };

  const toGet: DueRow[] = [];
  const toPay: DueRow[] = [];
  for (const [key, value] of totals) {
    if (value.amount === 0) continue;
    const row: DueRow = {
      key,
      name: nameFor(value.ref),
      amountMinor: Math.abs(value.amount),
      counterparty: value.ref,
    };
    if (value.amount > 0) toGet.push(row);
    else toPay.push(row);
  }
  const byLargest = (a: DueRow, b: DueRow) => b.amountMinor - a.amountMinor;
  return { toGet: toGet.sort(byLargest), toPay: toPay.sort(byLargest) };
}

export function matchPeopleByName(people: Person[], query: string): Person[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  return people
    .filter((p) => !p.isArchived && p.name.toLowerCase().includes(q))
    .slice(0, 6);
}

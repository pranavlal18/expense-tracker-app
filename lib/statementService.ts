import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import type { Expense, Loan, Person } from '../types/expense';
import type { CounterpartyRef, FinancialState } from '../types/ledger';
import { calculateNetBalance } from './ledger';
import { getReconciledObligations } from './settlementService';
import { formatINR } from './currency';
import { rupees } from './expenses';
import { toTodayLocalKey } from './month';

export type StatementItem = {
  id: string;
  sourceType: 'loan' | 'shared_expense';
  description: string;
  category: string;
  date: string;
  amountMinor: number;
  amountRupees: number;
  originalAmountMinor: number;
  originalAmountRupees: number;
  isPartiallySettled: boolean;
  direction: 'receivable' | 'payable';
};

export type StatementData = {
  personId: string;
  personName: string;
  balanceDirection: 'RECEIVABLE' | 'PAYABLE' | 'SETTLED';
  totalOutstandingMinor: number;
  totalOutstandingRupees: number;
  items: StatementItem[];
  generatedDate: string;
  generatedAtISO: string;
};

/**
 * Extract and aggregate statement data for a specific person.
 * Purely read-only: does not modify or create ledger entries.
 */
export function generateStatementData(params: {
  person: Person;
  expenses: Expense[];
  loans: Loan[];
  financialState: FinancialState;
  nowISO?: string;
}): StatementData {
  const { person, expenses, loans, financialState, nowISO } = params;
  const personRef: CounterpartyRef = { type: 'person', personId: person.id };

  const netMinor = calculateNetBalance(financialState.ledgerEntries, personRef);
  const balanceDirection: 'RECEIVABLE' | 'PAYABLE' | 'SETTLED' =
    netMinor > 0 ? 'RECEIVABLE' : netMinor < 0 ? 'PAYABLE' : 'SETTLED';
  const totalOutstandingMinor = Math.abs(netMinor);
  const totalOutstandingRupees = rupees(totalOutstandingMinor);

  // Retrieve reconciled obligations accounting for explicit & FIFO settlements
  const obligations = getReconciledObligations(personRef, financialState);

  // Filter only active outstanding obligations (exclude fully settled and voided)
  const activeObligations = obligations.filter(
    (o) => o.remainingAmountMinor > 0 && !o.isFullySettled
  );

  const items: StatementItem[] = [];

  for (const o of activeObligations) {
    let description = 'Expense obligation';
    let category = 'Other';
    let date = '';
    const itemDirection: 'receivable' | 'payable' =
      o.direction === 'counterparty_owes_user' ? 'receivable' : 'payable';

    if (o.sourceType === 'shared_expense') {
      const se = financialState.sharedExpenses[o.sourceId];
      if (se && se.status === 'active') {
        const exp = expenses.find((e) => e.id === se.expenseId);
        if (exp) {
          description = exp.note?.trim() || exp.category || 'Shared Expense';
          category = exp.category || 'Other';
          date = exp.date ? exp.date.slice(0, 10) : '';
        } else {
          description = 'Shared Expense';
        }
      } else {
        // Voided or missing shared expense - skip
        continue;
      }
    } else if (o.sourceType === 'loan') {
      const loan = loans.find((l) => l.id === o.sourceId);
      if (loan) {
        description =
          loan.note?.trim() ||
          (loan.type === 'lent' ? 'Loan Lent' : 'Loan Borrowed');
        category = 'Loan Repayment';
        date = loan.dateGiven ? loan.dateGiven.slice(0, 10) : '';
      } else {
        // Check ledger entry note if loan object not found directly in legacy array
        const entry = financialState.ledgerEntries.find(
          (e) => e.sourceId === o.sourceId && e.eventType === 'loan_opened'
        );
        description = entry?.note?.trim() || 'Loan Obligation';
        date = entry?.effectiveDate ? entry.effectiveDate.slice(0, 10) : '';
      }
    }

    items.push({
      id: o.sourceId,
      sourceType: o.sourceType,
      description,
      category,
      date: date || '—',
      amountMinor: o.remainingAmountMinor,
      amountRupees: rupees(o.remainingAmountMinor),
      originalAmountMinor: o.originalAmountMinor,
      originalAmountRupees: rupees(o.originalAmountMinor),
      isPartiallySettled: o.settledAmountMinor > 0,
      direction: itemDirection,
    });
  }

  // Sort items chronologically
  items.sort((a, b) => a.date.localeCompare(b.date));

  const generatedAtISO = nowISO || new Date().toISOString();
  const generatedDate = generatedAtISO.slice(0, 10);

  return {
    personId: person.id,
    personName: person.name,
    balanceDirection,
    totalOutstandingMinor,
    totalOutstandingRupees,
    items,
    generatedDate,
    generatedAtISO,
  };
}

/**
 * Build clean, minimal, professional HTML for the expense statement.
 * Completely self-contained for offline rendering.
 */
export function buildStatementHTML(data: StatementData): string {
  const isReceivable = data.balanceDirection === 'RECEIVABLE';
  const isPayable = data.balanceDirection === 'PAYABLE';
  const isSettled = data.balanceDirection === 'SETTLED';

  const badgeBg = isReceivable ? '#ECFDF5' : isPayable ? '#FEF2F2' : '#F3F4F6';
  const badgeColor = isReceivable ? '#065F46' : isPayable ? '#991B1B' : '#374151';
  const badgeBorder = isReceivable ? '#A7F3D0' : isPayable ? '#FECACA' : '#E5E7EB';
  const badgeText = isReceivable
    ? 'RECEIVABLE • They owe you'
    : isPayable
    ? 'PAYABLE • You owe them'
    : 'SETTLED • All balances clear';

  const amountColor = isReceivable ? '#059669' : isPayable ? '#DC2626' : '#4B5563';
  const formattedTotal = formatINR(data.totalOutstandingRupees);

  const rowsHTML =
    data.items.length === 0
      ? `<tr>
          <td colspan="3" style="text-align: center; padding: 24px; color: #6B7280; font-style: italic;">
            No active outstanding obligations. All balances are settled.
          </td>
        </tr>`
      : data.items
          .map((item) => {
            const partialNote = item.isPartiallySettled
              ? `<div style="font-size: 11px; color: #6B7280; margin-top: 2px;">
                  Partially settled (Original: ₹${item.originalAmountRupees.toLocaleString('en-IN')})
                </div>`
              : '';
            return `
            <tr style="border-bottom: 1px solid #E5E7EB;">
              <td style="padding: 12px 14px; font-size: 13px; color: #374151; white-space: nowrap; vertical-align: top;">
                ${item.date}
              </td>
              <td style="padding: 12px 14px; font-size: 14px; color: #111827; vertical-align: top;">
                <div style="font-weight: 500;">${escapeHTML(item.description)}</div>
                <div style="font-size: 11px; color: #6B7280; margin-top: 2px;">Category: ${escapeHTML(item.category)}</div>
                ${partialNote}
              </td>
              <td style="padding: 12px 14px; font-size: 14px; font-weight: 600; text-align: right; color: #111827; vertical-align: top; white-space: nowrap;">
                ₹${item.amountRupees.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </td>
            </tr>`;
          })
          .join('');

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <title>Expense Statement - ${escapeHTML(data.personName)}</title>
  <style>
    * {
      box-sizing: border-box;
      margin: 0;
      padding: 0;
    }
    body {
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
      color: #111827;
      background-color: #FFFFFF;
      padding: 40px 32px;
      line-height: 1.5;
    }
    .header {
      display: flex;
      justify-content: space-between;
      align-items: baseline;
      padding-bottom: 16px;
      border-bottom: 2px solid #E5E7EB;
      margin-bottom: 24px;
    }
    .app-title {
      font-size: 20px;
      font-weight: 800;
      letter-spacing: -0.5px;
      color: #10B8A0;
    }
    .statement-label {
      font-size: 12px;
      font-weight: 600;
      text-transform: uppercase;
      letter-spacing: 1px;
      color: #6B7280;
    }
    .meta-box {
      margin-bottom: 24px;
    }
    .person-label {
      font-size: 12px;
      font-weight: 600;
      text-transform: uppercase;
      color: #6B7280;
      letter-spacing: 0.5px;
      margin-bottom: 4px;
    }
    .person-name {
      font-size: 26px;
      font-weight: 700;
      color: #111827;
      line-height: 1.2;
    }
    .date-text {
      font-size: 13px;
      color: #6B7280;
      margin-top: 4px;
    }
    .balance-card {
      background-color: ${badgeBg};
      border: 1px solid ${badgeBorder};
      border-radius: 12px;
      padding: 20px 24px;
      margin-bottom: 28px;
      display: flex;
      justify-content: space-between;
      align-items: center;
    }
    .badge-pill {
      display: inline-block;
      font-size: 12px;
      font-weight: 700;
      letter-spacing: 0.5px;
      color: ${badgeColor};
      text-transform: uppercase;
      margin-bottom: 4px;
    }
    .balance-status-desc {
      font-size: 14px;
      color: #4B5563;
    }
    .total-amount {
      font-size: 28px;
      font-weight: 800;
      color: ${amountColor};
      text-align: right;
    }
    .table-container {
      margin-bottom: 28px;
      border: 1px solid #E5E7EB;
      border-radius: 8px;
      overflow: hidden;
    }
    table {
      width: 100%;
      border-collapse: collapse;
      text-align: left;
    }
    th {
      background-color: #F9FAFB;
      padding: 12px 14px;
      font-size: 11px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.5px;
      color: #4B5563;
      border-bottom: 1px solid #E5E7EB;
    }
    .total-row {
      background-color: #F9FAFB;
      border-top: 2px solid #E5E7EB;
    }
    .total-row td {
      padding: 14px;
      font-size: 15px;
      font-weight: 700;
      color: #111827;
    }
    .footer {
      text-align: center;
      font-size: 12px;
      color: #9CA3AF;
      padding-top: 16px;
      border-top: 1px solid #F3F4F6;
    }
    @media print {
      body {
        padding: 20px;
      }
    }
  </style>
</head>
<body>
  <div class="header">
    <div class="app-title">Expense Tracker</div>
    <div class="statement-label">Expense Statement</div>
  </div>

  <div class="meta-box">
    <div class="person-label">Statement For</div>
    <div class="person-name">${escapeHTML(data.personName)}</div>
    <div class="date-text">Generated on ${data.generatedDate}</div>
  </div>

  <div class="balance-card">
    <div>
      <div class="badge-pill">${badgeText}</div>
      <div class="balance-status-desc">${isReceivable ? 'Outstanding balance owed to you' : isPayable ? 'Outstanding balance you owe' : 'No balance due'}</div>
    </div>
    <div>
      <div class="total-amount">${formattedTotal}</div>
    </div>
  </div>

  <div class="table-container">
    <table>
      <thead>
        <tr>
          <th style="width: 25%;">Date</th>
          <th style="width: 50%;">Description</th>
          <th style="width: 25%; text-align: right;">Amount</th>
        </tr>
      </thead>
      <tbody>
        ${rowsHTML}
      </tbody>
      <tfoot>
        <tr class="total-row">
          <td colspan="2" style="text-align: right; padding-right: 14px;">Total Outstanding:</td>
          <td style="text-align: right; color: ${amountColor};">₹${data.totalOutstandingRupees.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
        </tr>
      </tfoot>
    </table>
  </div>

  <div class="footer">
    Generated for expense reference.
  </div>
</body>
</html>`;
}

/**
 * Generate and share the PDF statement via native device sharing.
 */
export async function generateAndShareStatementPDF(
  data: StatementData
): Promise<string> {
  const html = buildStatementHTML(data);
  const { uri } = await Print.printToFileAsync({ html });

  if (await Sharing.isAvailableAsync()) {
    await Sharing.shareAsync(uri, {
      UTI: '.pdf',
      mimeType: 'application/pdf',
      dialogTitle: `Expense Statement - ${data.personName}`,
    });
  }

  return uri;
}

function escapeHTML(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

import { toTodayLocalKey } from './month';
import { RECEIPT_NOTE_MAX } from './receiptParser';

/** Only amount and date carry a confidence, so only they can be flagged. */
export type ScanField = 'amount' | 'date';

export type AddPrefill = {
  amount?: number;
  category?: string;
  /** yyyy-MM-dd day key; never in the future. */
  date: string;
  note?: string;
  /** Fields that came from a low-confidence parse. */
  highlight: ScanField[];
};

const DAY_KEY_RE = /^\d{4}-\d{2}-\d{2}$/;
const SCAN_FIELDS: ScanField[] = ['amount', 'date'];

/** True for a real calendar day in the strict yyyy-MM-dd form. */
export function isValidDayKey(dayKey: string): boolean {
  if (!DAY_KEY_RE.test(dayKey)) return false;
  const [year, month, day] = dayKey.split('-').map(Number);
  if (month < 1 || month > 12 || day < 1) return false;
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return day <= daysInMonth;
}

function firstValue(value: string | string[] | undefined): string | undefined {
  if (Array.isArray(value)) return value[0];
  return value;
}

/**
 * Validate the `?amount=&category=&date=&note=&low=` prefill params produced by
 * the scan flow. Anything invalid is dropped so the form falls back to its
 * normal empty state instead of trusting the URL.
 */
export function parseAddParams(
  raw: Record<string, string | string[] | undefined>,
  categories: string[] = [],
  todayKey: string = toTodayLocalKey(),
): AddPrefill {
  const amountRaw = firstValue(raw.amount);
  let amount: number | undefined;
  if (amountRaw != null && amountRaw.trim() !== '') {
    const parsed = Number(amountRaw);
    if (Number.isFinite(parsed) && parsed > 0) amount = Math.round(parsed * 100) / 100;
  }

  const dateRaw = firstValue(raw.date);
  const scannedDate =
    dateRaw != null && isValidDayKey(dateRaw) && dateRaw <= todayKey ? dateRaw : undefined;
  const date = scannedDate ?? todayKey;

  const noteRaw = firstValue(raw.note);
  const trimmedNote = noteRaw != null ? noteRaw.trim() : '';
  const note = trimmedNote ? trimmedNote.slice(0, RECEIPT_NOTE_MAX) : undefined;

  const categoryRaw = firstValue(raw.category);
  let category: string | undefined;
  if (categoryRaw != null && categoryRaw.trim() !== '') {
    const wanted = categoryRaw.trim().toLowerCase();
    category = categories.find((candidate) => candidate.toLowerCase() === wanted);
  }

  const lowRaw = firstValue(raw.low);
  const requested = lowRaw ? lowRaw.split(',').map((field) => field.trim()) : [];
  const filled: Record<ScanField, boolean> = {
    amount: amount !== undefined,
    date: scannedDate !== undefined,
  };
  const highlight = SCAN_FIELDS.filter((field) => requested.includes(field) && filled[field]);

  return { amount, category, date, note, highlight };
}

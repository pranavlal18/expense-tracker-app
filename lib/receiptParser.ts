import { DEFAULT_CATEGORIES } from './categories';
import { toTodayLocalKey } from './month';

export type ReceiptConfidence = 'high' | 'low' | 'none';

export type ParsedReceipt = {
  amount?: number;
  /** yyyy-MM-dd day key (noon-anchor it with toNoonISO before storing). */
  date?: string;
  merchant?: string;
  category?: string;
  confidence: { amount: ReceiptConfidence; date: ReceiptConfidence };
};

export type ParseReceiptOptions = {
  /** The user's current category list; unknown matches fall back to Other. */
  categories?: string[];
  /** Injectable "today" local day key, for deterministic tests. */
  todayKey?: string;
};

/** Matches the 140-character note limit enforced by lib/expenseValidation.ts. */
export const RECEIPT_NOTE_MAX = 140;

const MONTHS: Record<string, number> = {
  jan: 1, january: 1,
  feb: 2, february: 2,
  mar: 3, march: 3,
  apr: 4, april: 4,
  may: 5,
  jun: 6, june: 6,
  jul: 7, july: 7,
  aug: 8, august: 8,
  sep: 9, sept: 9, september: 9,
  oct: 10, october: 10,
  nov: 11, november: 11,
  dec: 12, december: 12,
};

/** "Rs." / "Rs" glued to digits ("Rs500") so the leading letter is not read as a digit slip. */
const CURRENCY_PREFIX_RE = /\b(?:rs|inr|rupees?|mrp)\.?\s*(?=[\dOoIlSsBb])/gi;
const CURRENCY_MARKER_RE = /[\u20B9\u20A8]|\b(?:rs|inr|rupees?)\b\.?/i;

const STRONG_TOTAL_RE =
  /(?:grand\s*total|total\s*amount|amount\s*payable|net\s*amount|bill\s*amount|amount\s*paid|\btotals?\b|\bpaid\b|\bpayable\b|\bto\s*pay\b)/i;
const WEAK_TOTAL_RE = /(?:\bamount\b|\bamt\b|\bbalance\b|\bsub\s*total\b|\bdue\b|\bcharge\b)/i;

/** Lines about counts or tax rates are never the payable total. */
const NON_TOTAL_LINE_RE = /(?:\bitems?\b|\bqty\b|quantity|no\.\s*of|\bpax\b|%|\bpoints?\b|\bsavings?\b)/i;

/** Lines that only carry identifiers (phone, GSTIN, invoice, UTR, …). */
const IDENTIFIER_LINE_RE =
  /(?:gstin|gst\s*(?:no|in|id)\b|invoice\s*(?:no|#)|bill\s*(?:no|#|number)|inv\s*(?:no|#)|\butr\b|\btxn\b|transaction\s*(?:id|no|ref)|\bref\s*(?:no|#)|\border\s*(?:no|id|#)|\bphone\b|\bmobile\b|\bmob\b|\bph\b\s*[:.]|\btel\b|contact|account\s*(?:no|number)|\ba\/c\b|\bvehicle\b|\bvpa\b|\bifsc\b)/i;

const DATE_KEYWORD_RE = /(?:bill\s*date|invoice\s*date|\bdate\b|\bdt\b|dated)/i;

const ISO_DATE_RE = /\b(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})\b/;
/** Day-first is the default for ambiguous separators (03/04/2026 → 3 April). */
const DAY_FIRST_DATE_RE = /\b(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})\b/;
const MONTH_NAME_DATE_RE = /\b(\d{1,2})\s*[-\s]\s*([A-Za-z]{3,9})\.?\s*,?\s*[-\s]?\s*(\d{2,4})\b/;

const NUMBER_TOKEN_RE = /\d{1,3}(?:,\d{2,3})+(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?/g;

const PAYEE_PATTERNS: RegExp[] = [
  /\bpaid\s+to\s*[:\-]?\s*(.+)/i,
  /(?:payee|sent\s+to|money\s+sent\s+to|received\s+from)\s*[:\-]?\s*(.+)/i,
  /^\s*to\s*[:\-]\s*(.+)/i,
];

const MERCHANT_SKIP_RE =
  /(?:thank|welcome|visit\s*again|cash\s*memo|tax\s*invoice|original|duplicate|receipt|counter|table|server|successful|completed)/i;

type CategoryRule = {
  category: string;
  words: string[];
  /** Optional weight per word (default 1 = unchanged behavior). */
  wordWeights?: number[];
};

const CATEGORY_RULES: CategoryRule[] = [
  {
    category: 'Health',
    words: ['pharmacy', 'medical', 'hospital', 'clinic', 'chemist', 'apollo', 'medplus', 'netmeds', 'pharmeasy', 'diagnostic', 'pathology', 'dental', 'doctor', 'tablet', 'medicine', 'wellness'],
    wordWeights: [1, 1, 1, 1, 1, 2, 2, 2, 2, 1, 1, 1, 1, 1, 1, 1],
  },
  {
    category: 'Transport',
    words: ['petrol', 'diesel', 'fuel', 'indian oil', 'hp petrol', 'bpcl', 'shell', 'uber', 'ola', 'rapido', 'cab', 'taxi', 'auto', 'metro', 'train', 'irctc', 'toll', 'fastag', 'parking', 'cng', 'petrol pump'],
    wordWeights: [1, 2, 1, 2, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1],
  },
  {
    category: 'Food',
    words: ['restaurant', 'cafe', 'coffee', 'swiggy', 'zomato', 'domino', 'pizza', 'burger', 'bakery', 'biryani', 'dhaba', 'food', 'kitchen', 'eatery', 'grill', 'ice cream', 'canteen', 'cafeteria', 'tea'],
    wordWeights: [1, 1, 1, 2, 2, 2, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1],
  },
  {
    category: 'Bills',
    words: ['electricity', 'recharge', 'broadband', 'internet', 'airtel', 'jio', 'vodafone', 'bsnl', 'postpaid', 'prepaid', 'dth', 'water bill', 'gas bill', 'insurance', 'bill payment', 'bharat billpay', 'utility'],
    wordWeights: [1, 2, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 2, 1],
  },
  {
    category: 'Shopping',
    words: ['mall', 'store', 'mart', 'supermarket', 'bigbasket', 'dmart', 'amazon', 'flipkart', 'myntra', 'reliance fresh', 'retail', 'boutique', 'apparel', 'clothing', 'stationery', 'electronics'],
    wordWeights: [1, 1, 1, 1, 2, 2, 1, 1, 1, 1, 1, 1, 1, 1, 1],
  },
  {
    category: 'Entertainment',
    words: ['cinema', 'pvr', 'inox', 'movie', 'bookmyshow', 'netflix', 'spotify', 'theater', 'concert'],
    wordWeights: [1, 1, 1, 1, 2, 1, 1, 2, 2],
  },
  {
    category: 'Loan Repayment',
    words: ['loan', 'emi', 'repayment', 'credit card payment'],
    wordWeights: [1, 1, 1, 1],
  },
];

/** Whole-word match, so "tea" does not hit "steak" and "ola" does not hit "cola". */
function hasWord(haystack: string, word: string): boolean {
  const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(^|[^a-z0-9])${escaped}(?![a-z0-9])`, 'i').test(haystack);
}

function toLines(input: string | string[]): string[] {
  const raw = Array.isArray(input) ? input : input.split(/\r?\n/);
  return raw.map((line) => line.trim()).filter((line) => line.length > 0);
}

function isDigit(ch: string): boolean {
  return ch.length === 1 && ch >= '0' && ch <= '9';
}

function isLetter(ch: string): boolean {
  return /^[A-Za-z\u00C0-\u024F]$/.test(ch);
}

/**
 * OCR often swaps letters into digit runs (5O0.O0). Only rewrite runs that are
 * mostly digits so words like "Bills" or "Rs." survive untouched.
 */
function normalizeDigitRuns(line: string): string {
  return line.replace(/[0-9OoIlSsBb]{2,}(?:[.,][0-9OoIlSsBb]+)*/g, (run) => {
    if (!/\d/.test(run)) return run;
    const digits = (run.match(/\d/g) ?? []).length;
    const glyphs = run.replace(/[.,]/g, '').length;
    if (glyphs === 0 || digits / glyphs < 0.5) return run;
    return run.replace(/[Oo]/g, '0').replace(/[Il]/g, '1').replace(/[Ss]/g, '5').replace(/[Bb]/g, '8');
  });
}

/** True when the number is part of a date, time, percentage, quantity or an alphanumeric id. */
function isFragment(line: string, start: number, end: number): boolean {
  const prev = start > 0 ? line[start - 1] : '';
  const prev2 = start > 1 ? line[start - 2] : '';
  const next = end < line.length ? line[end] : '';
  const next2 = end + 1 < line.length ? line[end + 1] : '';
  const separator = (ch: string) => ch === '/' || ch === '-' || ch === ':' || ch === '.';

  if (separator(prev) && isDigit(prev2)) return true;
  if (separator(next) && isDigit(next2)) return true;
  if (isLetter(prev) || isLetter(next)) return true;
  if (next === '%' || (next === ' ' && next2 === '%')) return true;
  if (next === 'x' || next === 'X' || next === '\u00d7') return true;
  return false;
}

type AmountCandidate = { value: number; score: number };

function amountCandidates(lines: string[]): AmountCandidate[] {
  const normalized = lines.map((line) =>
    normalizeDigitRuns(line.replace(CURRENCY_PREFIX_RE, ' ').replace(/[\u20B9\u20A8]/g, ' ')),
  );
  const out: AmountCandidate[] = [];

  normalized.forEach((line, index) => {
    if (IDENTIFIER_LINE_RE.test(line)) return;
    const excluded = NON_TOTAL_LINE_RE.test(line);
    const strong = !excluded && STRONG_TOTAL_RE.test(lines[index]);
    const weak =
      !excluded &&
      !strong &&
      (WEAK_TOTAL_RE.test(lines[index]) || CURRENCY_MARKER_RE.test(lines[index]));
    const ownScore = strong ? 3 : weak ? 1 : 0;

    const prevLine = index > 0 ? normalized[index - 1] : '';
    const nextLine = index < normalized.length - 1 ? normalized[index + 1] : '';
    const neighbourStrong =
      (prevLine !== '' && !NON_TOTAL_LINE_RE.test(prevLine) && STRONG_TOTAL_RE.test(lines[index - 1])) ||
      (nextLine !== '' && !NON_TOTAL_LINE_RE.test(nextLine) && STRONG_TOTAL_RE.test(lines[index + 1]));

    const re = new RegExp(NUMBER_TOKEN_RE.source, 'g');
    let match: RegExpExecArray | null;
    while ((match = re.exec(line)) !== null) {
      const raw = match[0];
      const start = match.index;
      const end = start + raw.length;
      if (isFragment(line, start, end)) continue;

      const value = Number(raw.replace(/,/g, ''));
      if (!Number.isFinite(value) || value < 1 || value > 10_000_000) continue;
      // Long bare digit strings are phone numbers / ids, not money.
      if (!raw.includes('.') && !raw.includes(',') && raw.replace(/\D/g, '').length >= 6) continue;

      // A number on a line next to a total keyword (or the currency-only amount
      // line of a UPI screenshot) is as trustworthy as one beside the keyword.
      const score = Math.max(ownScore, neighbourStrong ? 2 : 0);
      out.push({ value: Math.round(value * 100) / 100, score });
    }
  });

  return out;
}

function pickAmount(candidates: AmountCandidate[]): { amount?: number; confidence: ReceiptConfidence } {
  if (candidates.length === 0) return { confidence: 'none' };
  const bestScore = Math.max(...candidates.map((candidate) => candidate.score));
  const pool = candidates.filter((candidate) => candidate.score === bestScore);
  // Among equally likely lines, the payable total is the largest one.
  const chosen = pool.reduce((a, b) => (b.value > a.value ? b : a));
  return { amount: chosen.value, confidence: bestScore >= 2 ? 'high' : 'low' };
}

function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function buildDayKey(year: number, month: number, day: number): string | undefined {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return undefined;
  if (year < 2000 || year > 2100) return undefined;
  if (month < 1 || month > 12) return undefined;
  if (day < 1 || day > daysInMonth(year, month)) return undefined;
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function fullYear(raw: string): number {
  const value = Number(raw);
  return raw.length === 2 ? 2000 + value : value;
}

type DateCandidate = { dayKey: string; score: number };

function dateCandidates(lines: string[], todayKey: string): DateCandidate[] {
  const out: DateCandidate[] = [];

  for (const rawLine of lines) {
    const line = normalizeDigitRuns(rawLine);
    let dayKey: string | undefined;

    const iso = line.match(ISO_DATE_RE);
    if (iso) {
      dayKey = buildDayKey(Number(iso[1]), Number(iso[2]), Number(iso[3]));
    }
    if (!dayKey) {
      const dayFirst = line.match(DAY_FIRST_DATE_RE);
      if (dayFirst) {
        dayKey = buildDayKey(fullYear(dayFirst[3]), Number(dayFirst[2]), Number(dayFirst[1]));
      }
    }
    if (!dayKey) {
      const monthName = line.match(MONTH_NAME_DATE_RE);
      const month = monthName ? MONTHS[monthName[2].toLowerCase()] : undefined;
      if (monthName && month) {
        dayKey = buildDayKey(fullYear(monthName[3]), month, Number(monthName[1]));
      }
    }

    if (!dayKey) continue;
    if (dayKey > todayKey) continue;
    out.push({ dayKey, score: DATE_KEYWORD_RE.test(rawLine) ? 2 : 1 });
  }

  return out;
}

function pickDate(candidates: DateCandidate[]): { dayKey?: string; confidence: ReceiptConfidence } {
  if (candidates.length === 0) return { confidence: 'none' };
  const bestScore = Math.max(...candidates.map((candidate) => candidate.score));
  const chosen = candidates.find((candidate) => candidate.score === bestScore);
  if (!chosen) return { confidence: 'none' };
  return { dayKey: chosen.dayKey, confidence: bestScore >= 2 ? 'high' : 'low' };
}

function cleanMerchant(raw: string): string {
  let text = raw.replace(/\s+/g, ' ').trim();
  text = text.replace(/[\u20B9\u20A8]?\s*\d[\d.,]*\s*$/, '');
  text = text.replace(/^[\s:;\-|\u2022*#.]+/, '').replace(/[\s:;\-|\u2022*#,]+$/, '');
  if (!/[A-Za-z]{2}/.test(text)) return '';
  return text.slice(0, RECEIPT_NOTE_MAX).trim();
}

function isMerchantLine(line: string): boolean {
  const text = line.trim();
  if (text.length < 3) return false;
  if (!/[A-Za-z]{3}/.test(text)) return false;
  const digits = (text.match(/\d/g) ?? []).length;
  if (digits / text.length > 0.3) return false;
  if (CURRENCY_MARKER_RE.test(text)) return false;
  if (STRONG_TOTAL_RE.test(text) || WEAK_TOTAL_RE.test(text)) return false;
  if (IDENTIFIER_LINE_RE.test(text) || NON_TOTAL_LINE_RE.test(text)) return false;
  if (DATE_KEYWORD_RE.test(text) || ISO_DATE_RE.test(text) || DAY_FIRST_DATE_RE.test(text)) return false;
  if (MERCHANT_SKIP_RE.test(text)) return false;
  return true;
}

function pickMerchant(lines: string[]): string | undefined {
  // UPI screenshots (GPay / PhonePe / Paytm) name the payee explicitly.
  for (const line of lines) {
    for (const pattern of PAYEE_PATTERNS) {
      const match = line.match(pattern);
      if (match && match[1]) {
        const cleaned = cleanMerchant(match[1]);
        if (cleaned) return cleaned;
      }
    }
  }

  for (const line of lines.slice(0, 8)) {
    if (!isMerchantLine(line)) continue;
    const cleaned = cleanMerchant(line);
    if (cleaned) return cleaned;
  }
  return undefined;
}

/**
 * Map receipt text onto one of the user's categories using a keyword table.
 * Matches outside the user's list (including a missing "Other") return Other.
 */
/** Maps a known merchant name to its category. */
function mapMerchantToCategory(merchant: string): string | undefined {
  const key = merchant.toLowerCase().trim();
  return merchantNameToCategory[key];
}

/** Maps known merchant name patterns to category names (for detection boost). */
const merchantNameToCategory: Record<string, string> = {
  // Restaurant chains
  'swiggy': 'Food',
  'zomato': 'Food',
  'dominos': 'Food',
  'pizza hut': 'Food',
  'kfc': 'Food',
  'burger king': 'Food',
  'mc donald': 'Food',
  'starbucks': 'Food',
  'costa coffee': 'Food',
  'flat white': 'Food',
  // Pharmacy/health chains
  'medplus': 'Health',
  'netmeds': 'Health',
  'pharmeasy': 'Health',
  'apollo': 'Health',
  'chemist': 'Health',
  // Fuel/petrol stations
  'indian oil': 'Transport',
  'hp petrol': 'Transport',
  'bpcl': 'Transport',
  'shell': 'Transport',
  'cng': 'Transport',
  'petrol pump': 'Transport',
  // Retail/mall chains
  'bigbasket': 'Shopping',
  'dmart': 'Shopping',
  'reliance fresh': 'Shopping',
  // Entertainment chains
  'bookmyshow': 'Entertainment',
  'pvr': 'Entertainment',
  'inox': 'Entertainment',
};

export function detectCategory(text: string, categories: string[] = DEFAULT_CATEGORIES): string {
  const haystack = text.toLowerCase();

  // Step 1: Check merchant name mapping first (strongest signal)
  const merchantCategory = mapMerchantToCategory(text);
  if (merchantCategory) {
    const match = categories.find((category) => category.toLowerCase() === merchantCategory.toLowerCase());
    return match ?? 'Other';
  }

  // Step 2: Weighted keyword matching across all rules
  let bestCategory: string | undefined;
  let bestScore = 0; // weighted sum of word hits

  for (const rule of CATEGORY_RULES) {
    const weights = rule.wordWeights || new Array(rule.words.length).fill(1);
    let weightedHits = 0;
    let wordCount = 0;

    for (let i = 0; i < rule.words.length; i++) {
      const word = rule.words[i];
      const weight = weights[i] || 1;
      if (hasWord(haystack, word)) {
        weightedHits += weight;
        wordCount += weight;
      }
    }

    // Score = weighted hits, with a small bonus for covering more of the rule's vocabulary
    const ruleScore = weightedHits * (1 + 0.1 * Math.min(wordCount / Math.max(rule.words.length, 1), 1));

    if (ruleScore > bestScore) {
      bestScore = ruleScore;
      bestCategory = rule.category;
    }
  }

  // Step 3: Check if the best category exists in the user's list
  if (!bestCategory) return 'Other';
  const match = categories.find((category) => category.toLowerCase() === bestCategory!.toLowerCase());
  return match ?? 'Other';
}

/**
 * Parse raw OCR text from a bill or UPI screenshot. Pure: no I/O, no React, no
 * network. `date` is a yyyy-MM-dd day key; anchor it with toNoonISO before saving.
 */
export function parseReceipt(input: string | string[], options: ParseReceiptOptions = {}): ParsedReceipt {
  const todayKey = options.todayKey ?? toTodayLocalKey();
  const lines = toLines(input);
  const text = lines.join('\n');

  const amount = pickAmount(amountCandidates(lines));
  const date = pickDate(dateCandidates(lines, todayKey));
  const merchant = pickMerchant(lines);
  const category = detectCategory(text, options.categories ?? DEFAULT_CATEGORIES);

  return {
    amount: amount.amount,
    date: date.dayKey ?? todayKey,
    merchant,
    category,
    confidence: {
      amount: amount.confidence,
      date: date.dayKey ? date.confidence : 'none',
    },
  };
}

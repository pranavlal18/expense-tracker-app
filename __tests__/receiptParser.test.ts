import { detectCategory, parseReceipt, RECEIPT_NOTE_MAX } from '../lib/receiptParser';
import { DEFAULT_CATEGORIES } from '../lib/categories';

const TODAY = '2026-11-17';

const RESTAURANT_BILL = `SPICE GARDEN RESTAURANT
12 MG Road, Indiranagar
Bengaluru 560038
GSTIN: 29ABCDE1234F1Z5
Ph: 9876543210

Bill No: 1024
Date: 12/09/2026

Paneer Tikka      320.00
Butter Naan (2)   100.00
Dal Makhani       280.00

Sub Total         700.00
GST @5%            35.00
Grand Total       735.00

Thank you! Visit again`;

const FUEL_RECEIPT = `INDIAN OIL PETROL PUMP
NH-48, Whitefield
Date: 03-10-2026
Time: 18:42:11
Vehicle No: KA 01 AB 1234

Product    Qty(L)   Rate     Amount
Petrol     12.50    106.50   1331.25
Amount Paid: Rs.1,331.25
UPI Ref No: 417812345678`;

const PHARMACY_BILL = `MEDPLUS PHARMACY
Store: Koramangala
Invoice Date : 21 Aug 2026
Bill Amount : ₹ 456.50
GSTIN 29AAACM1234B1Z2
Phone 080-12345678`;

const UPI_SCREENSHOT = `PhonePe
Transaction Successful
Paid to Cafe Coffee Day
₹ 185
17 Nov 2026, 9:41 pm
UTR: 419238471239
From: HDFC Bank`;

const NOISY_SCAN = `XEROX & STATIONERY
#@!%* ((
l23.4S
2O2b
~~~`;

test('parses a restaurant bill: grand total, day-first date, merchant, Food', () => {
  const parsed = parseReceipt(RESTAURANT_BILL, { todayKey: TODAY });

  expect(parsed.amount).toBe(735);
  expect(parsed.date).toBe('2026-09-12');
  expect(parsed.merchant).toBe('SPICE GARDEN RESTAURANT');
  expect(parsed.category).toBe('Food');
  expect(parsed.confidence.amount).toBe('high');
  expect(parsed.confidence.date).toBe('high');
});

test('parses a fuel receipt without picking up the vehicle number or UPI ref', () => {
  const parsed = parseReceipt(FUEL_RECEIPT, { todayKey: TODAY });

  expect(parsed.amount).toBe(1331.25);
  expect(parsed.date).toBe('2026-10-03');
  expect(parsed.merchant).toBe('INDIAN OIL PETROL PUMP');
  expect(parsed.category).toBe('Transport');
  expect(parsed.confidence.amount).toBe('high');
});

test('parses a pharmacy bill and ignores GSTIN, phone numbers and invoice digits', () => {
  const parsed = parseReceipt(PHARMACY_BILL, { todayKey: TODAY });

  expect(parsed.amount).toBe(456.5);
  expect(parsed.date).toBe('2026-08-21');
  expect(parsed.merchant).toBe('MEDPLUS PHARMACY');
  expect(parsed.category).toBe('Health');
});

test('parses a UPI payment screenshot using the payee line', () => {
  const parsed = parseReceipt(UPI_SCREENSHOT, { todayKey: TODAY });

  expect(parsed.amount).toBe(185);
  expect(parsed.date).toBe('2026-11-17');
  expect(parsed.merchant).toBe('Cafe Coffee Day');
  expect(parsed.category).toBe('Food');
  expect(parsed.confidence.amount).toBe('high');
  // The date line has no "date" keyword, so it is flagged for review.
  expect(parsed.confidence.date).toBe('low');
});

test('a noisy scan never claims high confidence and falls back to today', () => {
  const parsed = parseReceipt(NOISY_SCAN, { todayKey: TODAY, categories: ['Food', 'Other'] });

  expect(parsed.confidence.amount).toBe('low');
  expect(parsed.date).toBe(TODAY);
  expect(parsed.confidence.date).toBe('none');
  expect(parsed.category).toBe('Other');
});

test('accepts OCR text as lines as well as a single string', () => {
  const fromString = parseReceipt(RESTAURANT_BILL, { todayKey: TODAY });
  const fromLines = parseReceipt(RESTAURANT_BILL.split('\n'), { todayKey: TODAY });
  expect(fromLines).toEqual(fromString);
});

test('handles Indian digit grouping (1,23,456.00)', () => {
  const parsed = parseReceipt('SHARMA ELECTRONICS\nGrand Total: 1,23,456.00', { todayKey: TODAY });
  expect(parsed.amount).toBe(123456);
  expect(parsed.confidence.amount).toBe('high');
});

test('repairs O/0 and I/1 OCR slips in amounts', () => {
  const parsed = parseReceipt('ANNA CAFE\nT0TAL : 5O0.O0\nR5.2O GST', { todayKey: TODAY });
  expect(parsed.amount).toBe(500);
});

test('picks the largest plausible total when several total lines exist', () => {
  const parsed = parseReceipt('BIG BAZAAR\nTotal 500\nTax 40\nGrand Total 540', { todayKey: TODAY });
  expect(parsed.amount).toBe(540);
});

test('defaults ambiguous separated dates to day-first', () => {
  const parsed = parseReceipt('CORNER STORE\nDate: 03/04/2026\nTotal 120', { todayKey: TODAY });
  expect(parsed.date).toBe('2026-04-03');
  expect(parsed.confidence.date).toBe('high');
});

test('reads dd.mm.yyyy, dd MMM yyyy and yyyy-mm-dd', () => {
  expect(parseReceipt('X\nDate 05.06.2026\nTotal 10', { todayKey: TODAY }).date).toBe('2026-06-05');
  expect(parseReceipt('X\nDate 05 Jun 2026\nTotal 10', { todayKey: TODAY }).date).toBe('2026-06-05');
  expect(parseReceipt('X\nDate 2026-06-05\nTotal 10', { todayKey: TODAY }).date).toBe('2026-06-05');
});

test('missing date falls back to local today with none confidence', () => {
  const parsed = parseReceipt('TEA STALL\nTotal 30', { todayKey: TODAY });
  expect(parsed.date).toBe(TODAY);
  expect(parsed.confidence.date).toBe('none');
});

test('rejects impossible and future dates', () => {
  const impossible = parseReceipt('SHOP\nDate: 31/02/2026\nTotal 90', { todayKey: TODAY });
  expect(impossible.date).toBe(TODAY);
  expect(impossible.confidence.date).toBe('none');

  const future = parseReceipt('SHOP\nDate: 31/12/2099\nTotal 90', { todayKey: TODAY });
  expect(future.date).toBe(TODAY);
  expect(future.confidence.date).toBe('none');
});

test('a future date is skipped in favour of a past one on the same bill', () => {
  const parsed = parseReceipt('SHOP\nBill Date: 01/01/2099\nDue Date: 02/10/2026\nTotal 90', { todayKey: TODAY });
  expect(parsed.date).toBe('2026-10-02');
});

test('returns no amount when the text has no digits', () => {
  const parsed = parseReceipt('THANK YOU FOR VISITING', { todayKey: TODAY });
  expect(parsed.amount).toBeUndefined();
  expect(parsed.confidence.amount).toBe('none');
});

test('category falls back to Other when the match is not in the user list', () => {
  const parsed = parseReceipt(PHARMACY_BILL, { todayKey: TODAY, categories: ['Food', 'Other'] });
  expect(parsed.category).toBe('Other');
});

test('category keeps the user casing when the match exists in the list', () => {
  const parsed = parseReceipt(RESTAURANT_BILL, { todayKey: TODAY, categories: ['food', 'Other'] });
  expect(parsed.category).toBe('food');
});

test('detectCategory maps keywords onto the default categories', () => {
  expect(detectCategory('UBER TRIP INVOICE', DEFAULT_CATEGORIES)).toBe('Transport');
  expect(detectCategory('AIRTel postpaid recharge', DEFAULT_CATEGORIES)).toBe('Bills');
  expect(detectCategory('PVR Cinemas ticket', ['Entertainment', 'Other'])).toBe('Entertainment');
  // Entertainment is a default category, so cinema receipts are recognised.
  expect(detectCategory('PVR Cinemas ticket', DEFAULT_CATEGORIES)).toBe('Entertainment');
  expect(detectCategory('random line', DEFAULT_CATEGORIES)).toBe('Other');
});

test('merchant becomes the note and is capped at the 140-char limit', () => {
  const longName = 'A'.repeat(200);
  const parsed = parseReceipt(`${longName}\nTotal 10`, { todayKey: TODAY });
  expect(parsed.merchant).toBeDefined();
  expect((parsed.merchant ?? '').length).toBeLessThanOrEqual(RECEIPT_NOTE_MAX);
});

test('an empty input is handled without throwing', () => {
  const parsed = parseReceipt('', { todayKey: TODAY });
  expect(parsed.amount).toBeUndefined();
  expect(parsed.date).toBe(TODAY);
  expect(parsed.merchant).toBeUndefined();
  expect(parsed.category).toBe('Other');
  expect(parsed.confidence).toEqual({ amount: 'none', date: 'none' });
});

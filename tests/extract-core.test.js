import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  parseMoney, parseDate, validateGSTIN, formatINR, extractDocument,
  validateDocument, validateBatch, processBatch, applyCorrection,
  reviewQueue, toJSONExport, toCSVExport,
} from '../js/extract-core.js';
import { SAMPLE_DOCUMENTS } from '../js/sample-data.js';

const batch = () => processBatch(SAMPLE_DOCUMENTS);
const ruleOf = (doc, id) => doc.validations.find((r) => r.id === id);

// --- parsing primitives ---
test('parseMoney handles Indian comma format', () => {
  assert.equal(parseMoney('1,00,000'), 100000);
  assert.equal(parseMoney('₹12,34,567.50'), 1234567.5);
});
test('parseMoney handles Western format, Rs., and rejects junk', () => {
  assert.equal(parseMoney('100,000.00'), 100000);
  assert.equal(parseMoney('Rs. 2,500'), 2500);
  assert.equal(parseMoney('(1,000)'), -1000);
  assert.equal(parseMoney('not money'), null);
  assert.equal(parseMoney(''), null);
});
test('parseDate handles ISO, DD/MM/YYYY and month names', () => {
  assert.equal(parseDate('2026-12-08'), '2026-12-08');
  assert.equal(parseDate('05/12/2026'), '2026-12-05'); // Indian DD/MM
  assert.equal(parseDate('01 Dec 2026'), '2026-12-01');
  assert.equal(parseDate('December 1, 2026'), '2026-12-01');
});
test('parseDate rejects impossible dates', () => {
  assert.equal(parseDate('31/02/2026'), null);
  assert.equal(parseDate('yesterday'), null);
});
test('formatINR uses Indian grouping', () => {
  assert.equal(formatINR(100000), '₹1,00,000.00');
  assert.equal(formatINR(null), '—');
});

// --- GSTIN ---
test('validateGSTIN accepts well-formed GSTINs', () => {
  const v = validateGSTIN('27ABCDE1234F1Z5');
  assert.equal(v.valid, true);
  assert.equal(v.stateCode, '27');
  assert.equal(v.pan, 'ABCDE1234F');
  assert.equal(validateGSTIN('29AAKCK5678L1Z3').valid, true);
});
test('validateGSTIN rejects wrong length, bad PAN structure, bad state code', () => {
  assert.equal(validateGSTIN('27ABC1234F1Z5').valid, false); // 14 chars (error sample)
  assert.equal(validateGSTIN('27ABCD12345F1Z5').valid, false); // PAN shape wrong
  assert.equal(validateGSTIN('99ABCDE1234F1Z5').valid, false); // unknown state
  assert.equal(validateGSTIN('').valid, false);
  assert.equal(validateGSTIN(null).valid, false);
});

// --- extraction per sample ---
test('sample 1: clean intra-state invoice extracts fully', () => {
  const d = extractDocument(SAMPLE_DOCUMENTS[0].text, SAMPLE_DOCUMENTS[0].name);
  assert.equal(d.vendor.value, 'Aarav Office Supplies Pvt Ltd');
  assert.equal(d.gstin.value, '27ABCDE1234F1Z5');
  assert.equal(d.documentNumber.value, 'INV-2026-1042');
  assert.equal(d.invoiceDate.value, '2026-12-01');
  assert.equal(d.dueDate.value, '2026-12-31');
  assert.equal(d.currency.value, 'INR');
  assert.equal(d.lineItems.length, 3);
  assert.deepEqual(d.lineItems[0], {
    description: 'Printer Paper A4 (Box of 5 Reams)', qty: 10, rate: 350, amount: 3500,
    confidence: 0.95, source: 'Printer Paper A4 (Box of 5 Reams) | 10 | 350.00 | 3,500.00',
  });
  assert.equal(d.subtotal.value, 11500);
  assert.deepEqual(d.taxes.map((t) => [t.type, t.rate, t.amount]),
    [['CGST', 9, 1035], ['SGST', 9, 1035]]);
  assert.equal(d.total.value, 13570);
});
test('sample 2: IGST invoice with Indian-format amounts and qty x rate lines', () => {
  const d = extractDocument(SAMPLE_DOCUMENTS[1].text);
  assert.equal(d.vendor.value, 'Kaveri Cloud Services LLP');
  assert.equal(d.documentNumber.value, 'KCS/2026/089');
  assert.equal(d.invoiceDate.value, '2026-12-05');
  assert.equal(d.dueDate.value, '2027-01-04');
  assert.equal(d.lineItems[0].amount, 100000);
  assert.equal(d.subtotal.value, 150000);
  assert.deepEqual(d.taxes.map((t) => [t.type, t.rate, t.amount]), [['IGST', 18, 27000]]);
  assert.equal(d.total.value, 177000);
});
test('sample 3: error invoice still extracts stated (wrong) values', () => {
  const d = extractDocument(SAMPLE_DOCUMENTS[2].text);
  assert.equal(d.gstin.value, '27ABC1234F1Z5');
  assert.equal(d.lineItems.length, 2);
  assert.equal(d.subtotal.value, 38000);
  assert.equal(d.total.value, 47000);
});
test('sample 5: purchase order with CSV-style lines', () => {
  const d = extractDocument(SAMPLE_DOCUMENTS[4].text);
  assert.equal(d.documentType.value, 'Purchase Order');
  assert.equal(d.documentNumber.value, 'PO-2026-331');
  assert.equal(d.invoiceDate.value, '2026-12-08');
  assert.equal(d.lineItems.length, 2);
  assert.equal(d.total.value, 34810);
});
test('sample 6: delivery note has no due date or tax breakdown', () => {
  const d = extractDocument(SAMPLE_DOCUMENTS[5].text);
  assert.equal(d.documentType.value, 'Delivery Note');
  assert.equal(d.documentNumber.value, 'DN-2026-552');
  assert.equal(d.dueDate.value, null);
  assert.equal(d.taxes.length, 0);
  assert.equal(d.total.value, 9800);
});
test('every extracted field carries confidence and a source snippet', () => {
  const d = extractDocument(SAMPLE_DOCUMENTS[0].text);
  for (const key of ['vendor', 'gstin', 'documentNumber', 'invoiceDate', 'total']) {
    assert.ok(d[key].confidence > 0.7, key);
    assert.ok(d[key].source.length > 0, key);
  }
});
test('empty / junk input extracts nothing and fails required-fields', () => {
  const d = extractDocument('hello world\nnothing here');
  assert.equal(d.total.value, null);
  const rules = validateDocument(d);
  assert.equal(rules.find((r) => r.id === 'required-fields').status, 'fail');
});

// --- validation rules ---
test('clean samples pass every validation rule', () => {
  const { documents } = batch();
  for (const i of [0, 1, 4]) {
    assert.ok(documents[i].validations.every((r) => r.status === 'pass'),
      `${documents[i].name}: ${JSON.stringify(documents[i].validations.filter((r) => r.status !== 'pass'))}`);
    assert.equal(documents[i].status, 'pass');
  }
});
test('error sample fails line-items-sum, tax-maths, total-reconciliation, due-date-order, gstin-format', () => {
  const { documents } = batch();
  const d = documents[2];
  for (const id of ['line-items-sum', 'tax-maths', 'total-reconciliation', 'due-date-order', 'gstin-format']) {
    assert.equal(ruleOf(d, id).status, 'fail', id);
  }
  assert.equal(d.status, 'fail');
});
test('delivery note warns (not fails) on missing tax and due date', () => {
  const { documents } = batch();
  assert.equal(ruleOf(documents[5], 'tax-maths').status, 'warn');
  assert.equal(ruleOf(documents[5], 'due-date-order').status, 'warn');
  assert.equal(documents[5].status, 'warn');
});
test('duplicate detection flags the second occurrence only', () => {
  const { documents } = batch();
  assert.equal(ruleOf(documents[0], 'duplicate-detection').status, 'pass');
  assert.equal(ruleOf(documents[3], 'duplicate-detection').status, 'fail');
  assert.match(ruleOf(documents[3], 'duplicate-detection').message, /sample-1/);
});
test('batch summary: auto-approve rate, review fields, total value', () => {
  const { summary } = batch();
  assert.equal(summary.documents, 6);
  assert.equal(summary.autoApproved, 3);
  assert.equal(summary.autoApproveRate, 50);
  assert.equal(summary.failed, 2);
  assert.equal(summary.needsReview, 1);
  assert.ok(summary.fieldsNeedingReview >= 8);
  assert.equal(summary.totalValue, 295750);
});
test('review queue lists failed/low-confidence fields with reasons', () => {
  const { documents } = batch();
  const fields = documents[2].reviewQueue.map((r) => r.field);
  for (const f of ['gstin', 'subtotal', 'total', 'dueDate']) assert.ok(fields.includes(f), f);
  assert.equal(documents[0].reviewQueue.length, 0);
});

// --- corrections ---
test('correcting the total makes total-reconciliation pass on re-validation', () => {
  const { documents } = batch();
  const fixed = applyCorrection(documents[2], 'total', '44,000'); // 38,000 + 3,000 + 3,000
  validateBatch([fixed]);
  assert.equal(fixed.total.value, 44000);
  assert.equal(fixed.total.confidence, 1);
  assert.equal(ruleOf(fixed, 'total-reconciliation').status, 'pass');
  // Other deliberate errors still fail — correction is surgical.
  assert.equal(ruleOf(fixed, 'line-items-sum').status, 'fail');
});
test('correcting GSTIN and due date clears those rules; original doc untouched', () => {
  const { documents } = batch();
  let d = applyCorrection(documents[2], 'gstin', '27ABCDE1234F1Z5');
  d = applyCorrection(d, 'dueDate', '2027-01-09');
  validateBatch([d]);
  assert.equal(ruleOf(d, 'gstin-format').status, 'pass');
  assert.equal(ruleOf(d, 'due-date-order').status, 'pass');
  assert.equal(documents[2].gstin.value, '27ABC1234F1Z5');
  assert.deepEqual(d.correctedFields, ['gstin', 'dueDate']);
});
test('correcting a tax amount re-runs tax maths', () => {
  const { documents } = batch();
  let d = applyCorrection(documents[2], 'tax:CGST', '3420');
  d = applyCorrection(d, 'tax:SGST', '3420');
  validateBatch([d]);
  assert.equal(ruleOf(d, 'tax-maths').status, 'pass');
});

// --- export ---
test('JSON export has summary, fields with confidence, taxes, validations', () => {
  const { documents } = batch();
  const out = toJSONExport(documents);
  assert.equal(out.summary.documents, 6);
  assert.equal(out.documents.length, 6);
  assert.equal(out.documents[0].fields.total.value, 13570);
  assert.ok(out.documents[0].fields.total.confidence > 0);
  assert.equal(out.documents[0].taxes.length, 2);
  assert.equal(out.documents[0].validations.length, 8);
  assert.doesNotThrow(() => JSON.stringify(out));
});
test('CSV export: header + one row per document, values escaped', () => {
  const { documents } = batch();
  const csv = toCSVExport(documents);
  const lines = csv.trim().split('\n');
  assert.equal(lines.length, 7);
  assert.match(lines[0], /^document,type,vendor,gstin,document_number/);
  assert.match(lines[1], /INV-2026-1042/);
  assert.match(lines[1], /,13570,pass,0$/);
  assert.match(lines[2], /,,27000,177000,pass/); // IGST column, empty CGST/SGST
});
test('reviewQueue is exported and reflects corrections', () => {
  const { documents } = batch();
  const before = reviewQueue(documents[2]).length;
  const fixed = applyCorrection(documents[2], 'gstin', '27ABCDE1234F1Z5');
  validateBatch([fixed]);
  assert.ok(reviewQueue(fixed).length < before);
});

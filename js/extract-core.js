// DocExtract Studio — pure extraction + validation core.
// Rule/regex + statistical heuristics only. This is NOT an LLM and makes no
// network calls; the same module runs in the browser and under `node --test`.

export const LOW_CONFIDENCE = 0.75;
const TOLERANCE = 1.0; // rupees; allows rounding to nearest rupee

// ---------- number / date parsing ----------

/** Parse money in Indian (1,00,000) or Western (100,000) grouping, ₹/Rs/INR, decimals, (negatives). */
export function parseMoney(raw) {
  if (raw == null) return null;
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : null;
  let s = String(raw).trim();
  if (!s) return null;
  let negative = false;
  if (/^\(.*\)$/.test(s)) { negative = true; s = s.slice(1, -1); }
  s = s.replace(/₹|Rs\.?|INR|\$|€|£/gi, '').replace(/,/g, '').trim();
  if (!/^-?\d+(\.\d+)?$/.test(s)) return null;
  const n = Number(s);
  return negative ? -n : n;
}

const MONTHS = { jan:0,feb:1,mar:2,apr:3,may:4,jun:5,jul:6,aug:7,sep:8,sept:8,oct:9,nov:10,dec:11 };

/** Parse ISO, DD/MM/YYYY, DD-MM-YYYY, "1 Dec 2026", "December 1, 2026" -> ISO yyyy-mm-dd or null. */
export function parseDate(raw) {
  if (!raw) return null;
  const s = String(raw).trim().replace(/,/g, ' ').replace(/\s+/g, ' ');
  let y, m, d;
  let match = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (match) { [, y, m, d] = match.map(Number); m -= 1; }
  else if ((match = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/))) {
    // Indian convention: DD/MM/YYYY
    [, d, m, y] = match.map(Number); m -= 1;
  } else if ((match = s.match(/^(\d{1,2})(?:st|nd|rd|th)? ([A-Za-z]+) (\d{4})$/))) {
    d = Number(match[1]); m = MONTHS[match[2].slice(0, 4).toLowerCase()] ?? MONTHS[match[2].slice(0, 3).toLowerCase()]; y = Number(match[3]);
  } else if ((match = s.match(/^([A-Za-z]+) (\d{1,2})(?:st|nd|rd|th)? (\d{4})$/))) {
    m = MONTHS[match[1].slice(0, 4).toLowerCase()] ?? MONTHS[match[1].slice(0, 3).toLowerCase()]; d = Number(match[2]); y = Number(match[3]);
  } else return null;
  if (m == null || m < 0 || m > 11 || d < 1 || d > 31) return null;
  const dt = new Date(Date.UTC(y, m, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m || dt.getUTCDate() !== d) return null;
  return dt.toISOString().slice(0, 10);
}

/**
 * GSTIN format: 2-digit state code + 10-char PAN (5 letters, 4 digits, 1 letter)
 * + entity code + 'Z' + checksum char. Format only — the checksum digit itself
 * is not verified (that needs the official mod-36 algorithm + registry lookup).
 */
export function validateGSTIN(gstin) {
  if (!gstin) return { valid: false, reason: 'missing' };
  const g = String(gstin).trim().toUpperCase();
  if (g.length !== 15) return { valid: false, reason: `expected 15 characters, found ${g.length}` };
  if (!/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(g)) {
    return { valid: false, reason: 'does not match state-code + PAN + entity + Z + checksum pattern' };
  }
  const state = Number(g.slice(0, 2));
  if (!((state >= 1 && state <= 38) || state === 97)) return { valid: false, reason: `unknown state code ${g.slice(0, 2)}` };
  return { valid: true, stateCode: g.slice(0, 2), pan: g.slice(2, 12) };
}

export function formatINR(n) {
  if (n == null || !Number.isFinite(n)) return '—';
  return '₹' + n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

const round2 = (n) => Math.round(n * 100) / 100;
const field = (value, confidence, source) => ({ value, confidence, source: source || '' });
const missing = () => field(null, 0, '');

// ---------- extraction ----------

const DOC_TYPE_PATTERNS = [
  [/purchase\s*order/i, 'Purchase Order'],
  [/delivery\s*note|delivery\s*challan/i, 'Delivery Note'],
  [/tax\s*invoice|invoice/i, 'Invoice'],
];
const NON_VENDOR = /^(tax\s*invoice|invoice|purchase\s*order|delivery\s*note|delivery\s*challan|copy|original|duplicate|bill\s*to|ship\s*to|items?|description)\b/i;
const TOTALS_LINE = /sub\s*-?\s*total|grand\s*total|total\s*amount|amount\s*payable|^\s*total\b|\b(cgst|sgst|igst|utgst)\b/i;

function lastMoneyOnLine(line) {
  const matches = [...line.matchAll(/(?:₹|Rs\.?|INR)?\s*\(?-?[\d,]+(?:\.\d{1,2})?\)?/gi)]
    .map((m) => m[0]).filter((t) => /\d/.test(t));
  for (let i = matches.length - 1; i >= 0; i--) {
    const v = parseMoney(matches[i]);
    if (v != null) return v;
  }
  return null;
}

function parseLineItem(line) {
  if (TOTALS_LINE.test(line)) return null;
  let m;
  // Pipe columns: Description | qty | rate | amount
  if ((m = line.match(/^(.+?)\s*\|\s*([\d,]+(?:\.\d+)?)\s*\|\s*(?:₹|Rs\.?)?\s*([\d,]+(?:\.\d+)?)\s*\|\s*(?:₹|Rs\.?)?\s*([\d,]+(?:\.\d+)?)\s*$/))) {
    return item(m, 0.95, line);
  }
  // Qty x rate = amount
  if ((m = line.match(/^(.+?)\s+([\d,]+(?:\.\d+)?)\s*[x×]\s*(?:₹|Rs\.?)?\s*([\d,]+(?:\.\d+)?)\s*=\s*(?:₹|Rs\.?)?\s*([\d,]+(?:\.\d+)?)\s*$/i))) {
    return item(m, 0.93, line);
  }
  // CSV-ish: Description, qty, rate, amount
  if ((m = line.match(/^([^,]+?),\s*([\d]+(?:\.\d+)?),\s*([\d]+(?:\.\d+)?),\s*([\d]+(?:\.\d+)?)\s*$/))) {
    return item(m, 0.86, line);
  }
  // Whitespace columns (2+ spaces): Description    qty    rate    amount
  if ((m = line.match(/^(.+?)\s{2,}([\d,]+(?:\.\d+)?)\s{2,}(?:₹|Rs\.?)?\s*([\d,]+(?:\.\d+)?)\s{2,}(?:₹|Rs\.?)?\s*([\d,]+(?:\.\d+)?)\s*$/))) {
    return item(m, 0.82, line);
  }
  return null;
  function item(mm, confidence, source) {
    const description = mm[1].replace(/^\d+[.)]\s*/, '').trim();
    if (!description || /^(description|item|particulars)$/i.test(description)) return null;
    return {
      description,
      qty: parseMoney(mm[2]), rate: parseMoney(mm[3]), amount: parseMoney(mm[4]),
      confidence, source,
    };
  }
}

export function extractDocument(text, name = 'Untitled document') {
  const raw = String(text ?? '');
  const lines = raw.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const doc = { name, rawText: raw, taxes: [], lineItems: [], correctedFields: [] };

  // Document type
  doc.documentType = missing();
  for (const line of lines.slice(0, 6)) {
    const hit = DOC_TYPE_PATTERNS.find(([re]) => re.test(line));
    if (hit) { doc.documentType = field(hit[1], 0.9, line); break; }
  }
  if (!doc.documentType.value) doc.documentType = field('Invoice', 0.5, '');

  // Vendor: labelled wins; otherwise first plausible header line.
  doc.vendor = missing();
  for (const line of lines) {
    const m = line.match(/^(?:vendor|supplier|seller|from)\s*[:\-]\s*(.+)$/i);
    if (m) { doc.vendor = field(m[1].trim(), 0.96, line); break; }
  }
  if (!doc.vendor.value) {
    const first = lines.find((l) => !NON_VENDOR.test(l) && /[A-Za-z]{3,}/.test(l) && !/gstin|invoice\s*(no|number|date)|due\s*date/i.test(l));
    if (first) doc.vendor = field(first.replace(/[:\-]+$/, ''), /gstin/i.test(raw) ? 0.85 : 0.68, first);
  }

  // GSTIN (capture even malformed values so validation can flag them)
  doc.gstin = missing();
  const gstinMatch = raw.match(/GSTIN\s*[:\-]?\s*([0-9A-Za-z]{8,20})/i) || raw.match(/\b(\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z])\b/);
  if (gstinMatch) {
    const value = gstinMatch[1].toUpperCase();
    const srcLine = lines.find((l) => l.toUpperCase().includes(value)) || gstinMatch[0];
    doc.gstin = field(value, validateGSTIN(value).valid ? 0.98 : 0.55, srcLine);
  }

  // Document number
  doc.documentNumber = missing();
  const numPatterns = [
    /(?:invoice|purchase\s*order|po|delivery\s*note|document|bill)\s*(?:no\.?|number|#)\s*[:\-]?\s*([A-Za-z0-9][A-Za-z0-9\-/]*)/i,
    /(?:invoice|po)\s*[:\-]\s*([A-Za-z0-9][A-Za-z0-9\-/]*)/i,
  ];
  for (const line of lines) {
    const m = numPatterns.map((re) => line.match(re)).find(Boolean);
    if (m) { doc.documentNumber = field(m[1].replace(/[.,;]+$/, ''), 0.96, line); break; }
  }

  // Dates
  doc.invoiceDate = dateField(lines, /(?:invoice|order|document)\s*date\s*[:\-]?\s*(.+)$/i, 0.95)
    || dateField(lines, /^date\s*[:\-]\s*(.+)$/i, 0.8) || missing();
  doc.dueDate = dateField(lines, /(?:due\s*date|payment\s*due|pay\s*by)\s*[:\-]?\s*(.+)$/i, 0.95) || missing();

  // Currency
  if (/₹|\bINR\b|\bRs\.?\b/.test(raw)) doc.currency = field('INR', 0.95, (lines.find((l) => /₹|\bINR\b/.test(l)) || ''));
  else if (/\$|\bUSD\b/.test(raw)) doc.currency = field('USD', 0.9, '');
  else if (/€|\bEUR\b/.test(raw)) doc.currency = field('EUR', 0.9, '');
  else doc.currency = field('INR', 0.45, '');

  // Line items, subtotal, taxes, total
  doc.subtotal = missing();
  doc.total = missing();
  for (const line of lines) {
    const tax = line.match(/\b(CGST|SGST|IGST|UTGST)\b\s*(?:@\s*)?(\d+(?:\.\d+)?)?\s*%?/i);
    if (tax && !/sub\s*-?\s*total|grand\s*total/i.test(line)) {
      const amount = lastMoneyOnLine(line.replace(/\b(CGST|SGST|IGST|UTGST)\b\s*(?:@\s*)?\d+(?:\.\d+)?\s*%?/i, ''));
      if (amount != null) {
        doc.taxes.push({
          type: tax[1].toUpperCase(),
          rate: tax[2] != null ? Number(tax[2]) : null,
          amount, confidence: tax[2] != null ? 0.95 : 0.7, source: line,
        });
        continue;
      }
    }
    if (/sub\s*-?\s*total/i.test(line)) {
      const v = lastMoneyOnLine(line);
      if (v != null) doc.subtotal = field(v, 0.95, line);
      continue;
    }
    if (/grand\s*total|total\s*amount|amount\s*payable|^\s*total\b/i.test(line)) {
      const v = lastMoneyOnLine(line);
      if (v != null) doc.total = field(v, 0.95, line);
      continue;
    }
    const li = parseLineItem(line);
    if (li) doc.lineItems.push(li);
  }
  // Fallbacks with lower confidence
  if (doc.subtotal.value == null && doc.lineItems.length) {
    doc.subtotal = field(round2(doc.lineItems.reduce((s, i) => s + (i.amount || 0), 0)), 0.55, 'Computed from line items (no subtotal found)');
  }
  if (doc.total.value == null && doc.subtotal.value != null) {
    doc.total = field(round2(doc.subtotal.value + doc.taxes.reduce((s, t) => s + t.amount, 0)), 0.5, 'Computed as subtotal + tax (no total found)');
  }
  return doc;
}

function dateField(lines, re, confidence) {
  for (const line of lines) {
    const m = line.match(re);
    if (m) {
      const iso = parseDate(m[1].trim().split(/\s{2,}|\|/)[0]);
      if (iso) return field(iso, confidence, line);
      return field(null, 0.3, line); // labelled but unparseable — surface for review
    }
  }
  return null;
}

// ---------- validation ----------

const rule = (id, name, status, message) => ({ id, name, status, message });
const close = (a, b) => Math.abs(a - b) <= Math.max(TOLERANCE, Math.abs(b) * 0.005);

export function validateDocument(doc, duplicateOf = null) {
  const rules = [];
  const required = [
    ['vendor', 'Vendor'], ['documentNumber', 'Document number'],
    ['invoiceDate', 'Invoice date'], ['total', 'Total'],
  ];
  const missingReq = required.filter(([k]) => doc[k].value == null || doc[k].value === '').map(([, l]) => l);
  rules.push(rule('required-fields', 'Required fields present',
    missingReq.length ? 'fail' : 'pass',
    missingReq.length ? `Missing: ${missingReq.join(', ')}.` : 'Vendor, document number, date and total all extracted.'));

  if (!doc.gstin.value) rules.push(rule('gstin-format', 'GSTIN format', 'warn', 'No GSTIN found — cannot verify vendor tax registration.'));
  else {
    const v = validateGSTIN(doc.gstin.value);
    rules.push(rule('gstin-format', 'GSTIN format', v.valid ? 'pass' : 'fail',
      v.valid ? `Valid format — state code ${v.stateCode}, PAN ${v.pan}.` : `Invalid GSTIN "${doc.gstin.value}": ${v.reason}.`));
  }

  if (!doc.lineItems.length) {
    rules.push(rule('line-items-sum', 'Line items sum to subtotal', 'warn', 'No line items extracted.'));
    rules.push(rule('line-item-arithmetic', 'Line item qty × rate = amount', 'warn', 'No line items extracted.'));
  } else {
    const sum = round2(doc.lineItems.reduce((s, i) => s + (i.amount || 0), 0));
    if (doc.subtotal.value == null) rules.push(rule('line-items-sum', 'Line items sum to subtotal', 'warn', 'No subtotal to compare against.'));
    else rules.push(rule('line-items-sum', 'Line items sum to subtotal',
      close(sum, doc.subtotal.value) ? 'pass' : 'fail',
      `Line items sum to ${formatINR(sum)} vs subtotal ${formatINR(doc.subtotal.value)} (difference ${formatINR(round2(sum - doc.subtotal.value))}).`));
    const bad = doc.lineItems.filter((i) => i.qty != null && i.rate != null && i.amount != null && !close(round2(i.qty * i.rate), i.amount));
    rules.push(rule('line-item-arithmetic', 'Line item qty × rate = amount',
      bad.length ? 'fail' : 'pass',
      bad.length ? `${bad.length} line(s) don't multiply out: ${bad.map((i) => i.description).join('; ')}.` : 'Every line multiplies out.'));
  }

  if (!doc.taxes.length) {
    rules.push(rule('tax-maths', 'Tax maths (rate × taxable value)', 'warn', 'No CGST/SGST/IGST breakdown found.'));
  } else if (doc.subtotal.value == null) {
    rules.push(rule('tax-maths', 'Tax maths (rate × taxable value)', 'warn', 'No taxable subtotal to verify tax against.'));
  } else {
    const problems = [];
    for (const t of doc.taxes) {
      if (t.rate == null) { problems.push(`${t.type}: no rate stated`); continue; }
      const expected = round2(doc.subtotal.value * t.rate / 100);
      if (!close(t.amount, expected)) problems.push(`${t.type} @ ${t.rate}% of ${formatINR(doc.subtotal.value)} should be ${formatINR(expected)}, stated ${formatINR(t.amount)}`);
    }
    const hardFail = problems.some((p) => p.includes('should be'));
    rules.push(rule('tax-maths', 'Tax maths (rate × taxable value)',
      problems.length ? (hardFail ? 'fail' : 'warn') : 'pass',
      problems.length ? problems.join('; ') + '.' : 'Each tax amount equals rate × subtotal.'));
  }

  if (doc.subtotal.value == null || doc.total.value == null) {
    rules.push(rule('total-reconciliation', 'Total reconciliation (subtotal + tax = total)', 'warn', 'Subtotal or total missing.'));
  } else {
    const expected = round2(doc.subtotal.value + doc.taxes.reduce((s, t) => s + t.amount, 0));
    rules.push(rule('total-reconciliation', 'Total reconciliation (subtotal + tax = total)',
      close(expected, doc.total.value) ? 'pass' : 'fail',
      `Subtotal + tax = ${formatINR(expected)} vs stated total ${formatINR(doc.total.value)}.`));
  }

  if (!doc.dueDate.value) rules.push(rule('due-date-order', 'Due date on/after invoice date', 'warn', 'No due date found.'));
  else if (!doc.invoiceDate.value) rules.push(rule('due-date-order', 'Due date on/after invoice date', 'warn', 'No invoice date to compare against.'));
  else rules.push(rule('due-date-order', 'Due date on/after invoice date',
    doc.dueDate.value >= doc.invoiceDate.value ? 'pass' : 'fail',
    doc.dueDate.value >= doc.invoiceDate.value
      ? `Due ${doc.dueDate.value}, invoiced ${doc.invoiceDate.value}.`
      : `Due date ${doc.dueDate.value} is before invoice date ${doc.invoiceDate.value}.`));

  rules.push(rule('duplicate-detection', 'Duplicate detection (batch)',
    duplicateOf ? 'fail' : 'pass',
    duplicateOf
      ? `Same document number${doc.gstin.value ? ' and GSTIN' : ''} as "${duplicateOf}" earlier in this batch — possible duplicate payment risk.`
      : 'No earlier document in this batch shares this number.'));
  return rules;
}

const FIELD_LABELS = {
  vendor: 'Vendor', gstin: 'GSTIN', documentType: 'Document type', documentNumber: 'Document number',
  invoiceDate: 'Invoice / order date', dueDate: 'Due date', currency: 'Currency',
  subtotal: 'Subtotal', total: 'Total',
};
const RULE_FIELDS = {
  'required-fields': ['vendor', 'documentNumber', 'invoiceDate', 'total'],
  'gstin-format': ['gstin'],
  'line-items-sum': ['subtotal'],
  'tax-maths': [], // tax entries added separately
  'total-reconciliation': ['total'],
  'due-date-order': ['dueDate', 'invoiceDate'],
  'duplicate-detection': ['documentNumber'],
};

/** Fields a human should look at: low-confidence, missing, or implicated by a failed rule. */
export function reviewQueue(doc) {
  const queue = new Map();
  const add = (key, label, value, confidence, reason, source) => {
    if (!queue.has(key)) queue.set(key, { field: key, label, value, confidence, reason, source: source || '' });
    else if (!queue.get(key).reason.includes(reason)) queue.get(key).reason += ' ' + reason;
  };
  for (const [key, label] of Object.entries(FIELD_LABELS)) {
    const f = doc[key];
    if (f.value == null || f.value === '') add(key, label, f.value, f.confidence, 'Not extracted — enter manually.', f.source);
    else if (f.confidence < LOW_CONFIDENCE) add(key, label, f.value, f.confidence, `Low extraction confidence (${Math.round(f.confidence * 100)}%).`, f.source);
  }
  for (const t of doc.taxes) {
    if (t.confidence < LOW_CONFIDENCE || t.rate == null) {
      add(`tax:${t.type}`, `${t.type} amount`, t.amount, t.confidence, t.rate == null ? 'Tax rate not stated.' : 'Low extraction confidence.', t.source);
    }
  }
  for (const r of doc.validations || []) {
    if (r.status !== 'fail') continue;
    for (const key of RULE_FIELDS[r.id] || []) {
      add(key, FIELD_LABELS[key], doc[key].value, doc[key].confidence, `Failed validation: ${r.name}.`, doc[key].source);
    }
    if (r.id === 'tax-maths') for (const t of doc.taxes) {
      add(`tax:${t.type}`, `${t.type} amount`, t.amount, t.confidence, 'Failed validation: Tax maths.', t.source);
    }
  }
  return [...queue.values()];
}

export function documentStatus(doc) {
  const v = doc.validations || [];
  if (v.some((r) => r.status === 'fail')) return 'fail';
  if (v.some((r) => r.status === 'warn') || reviewQueue(doc).length) return 'warn';
  return 'pass';
}

/** Apply a human correction, returning a new document (confidence 1.0, marked corrected). */
export function applyCorrection(doc, fieldKey, rawValue) {
  const next = structuredClone(doc);
  const isMoney = ['subtotal', 'total'].includes(fieldKey) || fieldKey.startsWith('tax:');
  const isDate = ['invoiceDate', 'dueDate'].includes(fieldKey);
  let value = rawValue;
  if (isMoney) value = parseMoney(rawValue);
  else if (isDate) value = parseDate(rawValue) || String(rawValue).trim();
  else value = String(rawValue).trim();
  if (fieldKey.startsWith('tax:')) {
    const type = fieldKey.slice(4);
    const tax = next.taxes.find((t) => t.type === type);
    if (tax) { tax.amount = value; tax.confidence = 1; tax.source = 'Manual correction'; }
    else next.taxes.push({ type, rate: null, amount: value, confidence: 1, source: 'Manual correction' });
  } else if (next[fieldKey]) {
    next[fieldKey] = field(value, 1, 'Manual correction');
  } else {
    throw new Error(`Unknown field: ${fieldKey}`);
  }
  if (!next.correctedFields.includes(fieldKey)) next.correctedFields.push(fieldKey);
  return next;
}

/** (Re)validate a batch in place order: duplicate = same number (+GSTIN) seen earlier. */
export function validateBatch(docs) {
  const seen = new Map();
  for (const doc of docs) {
    const num = doc.documentNumber.value ? String(doc.documentNumber.value).toUpperCase() : null;
    const key = num ? `${num}|${doc.gstin.value || ''}` : null;
    const duplicateOf = key && seen.has(key) ? seen.get(key) : null;
    if (key && !seen.has(key)) seen.set(key, doc.name);
    doc.validations = validateDocument(doc, duplicateOf);
    doc.status = documentStatus(doc);
    doc.reviewQueue = reviewQueue(doc);
  }
  return docs;
}

export function batchSummary(docs) {
  const autoApproved = docs.filter((d) => d.status === 'pass').length;
  return {
    documents: docs.length,
    autoApproved,
    autoApproveRate: docs.length ? Math.round((autoApproved / docs.length) * 1000) / 10 : 0,
    needsReview: docs.filter((d) => d.status === 'warn').length,
    failed: docs.filter((d) => d.status === 'fail').length,
    fieldsNeedingReview: docs.reduce((s, d) => s + (d.reviewQueue?.length || 0), 0),
    totalValue: round2(docs.reduce((s, d) => s + (d.total.value || 0), 0)),
  };
}

export function processBatch(inputs) {
  const docs = validateBatch(inputs.map(({ name, text }) => extractDocument(text, name)));
  return { documents: docs, summary: batchSummary(docs) };
}

// ---------- export ----------

export function toJSONExport(docs) {
  return {
    exportedBy: 'DocExtract Studio (rule-based extraction, client-side)',
    summary: batchSummary(docs),
    documents: docs.map((d) => ({
      name: d.name, status: d.status, correctedFields: d.correctedFields,
      fields: Object.fromEntries(Object.keys(FIELD_LABELS).map((k) => [k, d[k]])),
      taxes: d.taxes, lineItems: d.lineItems,
      validations: d.validations, reviewQueue: d.reviewQueue,
    })),
  };
}

const csvCell = (v) => {
  const s = v == null ? '' : String(v);
  return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
};

export function toCSVExport(docs) {
  const header = ['document', 'type', 'vendor', 'gstin', 'document_number', 'invoice_date', 'due_date',
    'currency', 'subtotal', 'cgst', 'sgst', 'igst', 'total', 'status', 'fields_needing_review'];
  const taxAmt = (d, type) => d.taxes.find((t) => t.type === type)?.amount ?? '';
  const rows = docs.map((d) => [
    d.name, d.documentType.value, d.vendor.value, d.gstin.value, d.documentNumber.value,
    d.invoiceDate.value, d.dueDate.value, d.currency.value, d.subtotal.value,
    taxAmt(d, 'CGST'), taxAmt(d, 'SGST'), taxAmt(d, 'IGST'), d.total.value,
    d.status, d.reviewQueue?.length ?? 0,
  ].map(csvCell).join(','));
  return [header.join(','), ...rows].join('\n') + '\n';
}

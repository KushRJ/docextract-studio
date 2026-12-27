// DocExtract Studio — DOM wiring. All extraction/validation lives in
// extract-core.js (pure, unit-tested); this file only renders and handles input.
import {
  extractDocument, validateBatch, batchSummary, applyCorrection,
  parseMoney, parseDate, formatINR, toJSONExport, toCSVExport, LOW_CONFIDENCE,
} from './extract-core.js';
import { SAMPLE_DOCUMENTS } from './sample-data.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

let docs = [];
let selected = 0;
let pasteCount = 0;

const STATUS_LABEL = { pass: 'Auto-approved', warn: 'Needs review', fail: 'Failed validation' };
const FIELD_ROWS = [
  ['vendor', 'Vendor'], ['gstin', 'GSTIN'], ['documentType', 'Document type'],
  ['documentNumber', 'Document number'], ['invoiceDate', 'Invoice / order date'],
  ['dueDate', 'Due date'], ['currency', 'Currency'], ['subtotal', 'Subtotal'], ['total', 'Total'],
];

function showError(msg) {
  const box = $('error-box');
  box.textContent = msg || '';
  box.hidden = !msg;
}

function refresh(message) {
  validateBatch(docs);
  if (selected >= docs.length) selected = Math.max(0, docs.length - 1);
  renderDashboard();
  renderList();
  renderDetail();
  if (message) $('batch-status').textContent = message;
}

function renderDashboard() {
  const s = batchSummary(docs);
  const kpis = [
    ['Documents processed', s.documents, `${s.autoApproved} auto-approved · ${s.needsReview} need review · ${s.failed} failed`, false],
    ['Auto-approve rate', docs.length ? `${s.autoApproveRate}%` : '—', 'Passed every validation rule untouched', true],
    ['Fields needing review', s.fieldsNeedingReview, 'Low-confidence or failed-validation fields', false],
    ['Total value extracted', docs.length ? formatINR(s.totalValue) : '—', 'Sum of document totals in batch', false],
  ];
  $('kpis').innerHTML = kpis.map(([label, value, note, accent]) => `
    <div class="kpi${accent ? ' kpi-accent' : ''}">
      <p class="kpi-label">${esc(label)}</p>
      <p class="kpi-value">${esc(value)}</p>
      <p class="kpi-note">${esc(note)}</p>
    </div>`).join('');
  $('empty-state').hidden = docs.length > 0;
  $('export-json').disabled = $('export-csv').disabled = docs.length === 0;
}

function renderList() {
  $('doc-list').innerHTML = docs.map((d, i) => `
    <li>
      <button type="button" class="doc-item" data-index="${i}" aria-current="${i === selected}">
        <span class="status status-${d.status}">${STATUS_LABEL[d.status]}</span>
        <span>
          <span class="doc-name">${esc(d.name)}</span><br>
          <span class="doc-meta">${esc(d.vendor.value || 'Unknown vendor')} · ${esc(d.documentType.value || '')}
            ${esc(d.documentNumber.value || 'no number')} · ${esc(d.invoiceDate.value || 'no date')}
            ${d.reviewQueue.length ? `· ${d.reviewQueue.length} field(s) to review` : ''}</span>
        </span>
        <span class="doc-total">${d.total.value != null ? esc(formatINR(d.total.value)) : '—'}</span>
      </button>
    </li>`).join('');
  for (const btn of $('doc-list').querySelectorAll('.doc-item')) {
    btn.addEventListener('click', () => { selected = Number(btn.dataset.index); renderList(); renderDetail(); });
  }
}

function confCell(f) {
  const pct = Math.round((f.confidence || 0) * 100);
  const cls = pct >= 75 ? '' : pct >= 50 ? ' low' : ' vlow';
  return `<div class="conf"><span class="conf-bar" role="img" aria-label="Confidence ${pct} percent">
    <span class="conf-fill${cls}" style="display:block;width:${pct}%"></span></span><span>${pct}%</span></div>`;
}

function fieldValue(key, f) {
  if (f.value == null || f.value === '') return '<span class="muted">not extracted</span>';
  if (key === 'subtotal' || key === 'total') return esc(formatINR(f.value));
  return esc(f.value);
}

function renderDetail() {
  const panel = $('detail-panel');
  const d = docs[selected];
  if (!d) { panel.hidden = true; return; }
  panel.hidden = false;
  $('detail-heading').textContent = `3 · ${d.name}`;
  $('detail-status').innerHTML =
    `<span class="status status-${d.status}">${STATUS_LABEL[d.status]}</span>`;

  const fieldsTable = `
    <h3 class="subhead">Extracted fields</h3>
    <table>
      <thead><tr><th scope="col">Field</th><th scope="col">Value</th><th scope="col">Confidence</th><th scope="col">Source snippet</th></tr></thead>
      <tbody>${FIELD_ROWS.map(([key, label]) => `
        <tr>
          <th scope="row">${label}${d.correctedFields.includes(key) ? ' <span class="corrected">(corrected)</span>' : ''}</th>
          <td>${fieldValue(key, d[key])}</td>
          <td>${confCell(d[key])}</td>
          <td class="source">${esc(d[key].source || '—')}</td>
        </tr>`).join('')}
        ${d.taxes.map((t) => `
        <tr>
          <th scope="row">${esc(t.type)}${t.rate != null ? ` @ ${t.rate}%` : ''}${d.correctedFields.includes(`tax:${t.type}`) ? ' <span class="corrected">(corrected)</span>' : ''}</th>
          <td>${esc(formatINR(t.amount))}</td>
          <td>${confCell(t)}</td>
          <td class="source">${esc(t.source)}</td>
        </tr>`).join('')}
      </tbody>
    </table>`;

  const itemsTable = d.lineItems.length ? `
    <h3 class="subhead">Line items</h3>
    <table>
      <thead><tr><th scope="col">Description</th><th scope="col" class="num">Qty</th>
      <th scope="col" class="num">Rate</th><th scope="col" class="num">Amount</th><th scope="col">Confidence</th></tr></thead>
      <tbody>${d.lineItems.map((i) => `
        <tr><td>${esc(i.description)}</td><td class="num">${esc(i.qty)}</td>
        <td class="num">${esc(formatINR(i.rate))}</td><td class="num">${esc(formatINR(i.amount))}</td>
        <td>${confCell(i)}</td></tr>`).join('')}
      </tbody>
    </table>` : '<h3 class="subhead">Line items</h3><p class="empty">No line items extracted from this document.</p>';

  const icons = { pass: '✓', warn: '!', fail: '✕' };
  const rules = `
    <h3 class="subhead">Validation</h3>
    <ul class="rules">${d.validations.map((r) => `
      <li class="rule rule-${r.status}">
        <span class="rule-icon" aria-hidden="true">${icons[r.status]}</span>
        <div><p class="rule-name">${esc(r.name)} — ${r.status}</p>
        <p class="rule-msg">${esc(r.message)}</p></div>
      </li>`).join('')}
    </ul>`;

  const review = d.reviewQueue.length ? `
    <h3 class="subhead">Review queue (${d.reviewQueue.length})</h3>
    <p class="muted">Correct a value and validation re-runs immediately. Dates as YYYY-MM-DD; amounts may use Indian grouping (1,00,000).</p>
    ${d.reviewQueue.map((r) => `
      <div class="review-item">
        <p><strong>${esc(r.label)}</strong> — ${esc(r.reason)}
          ${r.source ? `<br><span class="source">Source: ${esc(r.source)}</span>` : ''}</p>
        <form class="review-form" data-field="${esc(r.field)}">
          <label class="sr-only" for="fix-${esc(r.field)}">Corrected ${esc(r.label)}</label>
          <input type="text" id="fix-${esc(r.field)}" name="value"
            value="${esc(r.value ?? '')}" placeholder="Enter corrected value" autocomplete="off">
          <button type="submit" class="btn">Apply correction</button>
        </form>
      </div>`).join('')}`
    : '<h3 class="subhead">Review queue</h3><p class="empty">Nothing to review — every field is high-confidence and all validations pass.</p>';

  $('detail').innerHTML = `
    <div class="detail-grid">
      <div>${fieldsTable}${itemsTable}</div>
      <div>${rules}${review}</div>
    </div>
    <details>
      <summary>Raw document text</summary>
      <pre class="raw">${esc(d.rawText)}</pre>
    </details>`;

  for (const form of $('detail').querySelectorAll('.review-form')) {
    form.addEventListener('submit', (ev) => {
      ev.preventDefault();
      const fieldKey = form.dataset.field;
      const value = form.elements.value.value.trim();
      if (!value) { showError('Enter a corrected value first.'); return; }
      const isMoney = ['subtotal', 'total'].includes(fieldKey) || fieldKey.startsWith('tax:');
      const isDate = ['invoiceDate', 'dueDate'].includes(fieldKey);
      if (isMoney && parseMoney(value) == null) { showError(`"${value}" is not a valid amount.`); return; }
      if (isDate && !parseDate(value)) { showError(`"${value}" is not a recognisable date (try YYYY-MM-DD).`); return; }
      showError('');
      docs[selected] = applyCorrection(docs[selected], fieldKey, value);
      refresh(`Corrected ${fieldKey} on ${docs[selected].name}; validation re-run.`);
    });
  }
}

// ---------- input handling ----------
function loadSamples() {
  docs = SAMPLE_DOCUMENTS.map(({ name, text }) => extractDocument(text, name));
  selected = 0;
  showError('');
  refresh(`Sample batch loaded: ${docs.length} fictional documents (one with deliberate errors, one duplicate). Select a document to inspect it.`);
}

$('load-samples').addEventListener('click', loadSamples);
$('clear-batch').addEventListener('click', () => {
  docs = []; selected = 0; showError('');
  refresh('Batch cleared. Upload files, paste text, or reload the samples.');
});

$('add-paste').addEventListener('click', () => {
  const text = $('doc-paste').value.trim();
  if (text.length < 20) { showError('Paste a fuller document first — at least a vendor, a number and a total.'); return; }
  showError('');
  pasteCount += 1;
  docs.push(extractDocument(text, `pasted-document-${pasteCount}.txt`));
  selected = docs.length - 1;
  $('doc-paste').value = '';
  refresh(`Added pasted document ${pasteCount} and extracted its fields.`);
});

$('doc-files').addEventListener('change', async (ev) => {
  const files = [...ev.target.files];
  if (!files.length) return;
  const problems = [];
  let added = 0;
  for (const file of files) {
    if (!/\.(txt|md|csv)$/i.test(file.name)) { problems.push(`${file.name}: only .txt/.md/.csv supported`); continue; }
    if (file.size > 1024 * 1024) { problems.push(`${file.name}: larger than 1 MB`); continue; }
    const text = await file.text();
    if (!text.trim()) { problems.push(`${file.name}: empty file`); continue; }
    docs.push(extractDocument(text, file.name));
    added += 1;
  }
  ev.target.value = '';
  if (added) selected = docs.length - added;
  showError(problems.join(' · '));
  refresh(added ? `Added ${added} uploaded document(s), processed locally.` : 'No documents were added.');
});

// ---------- export ----------
function download(filename, content, type) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = document.createElement('a');
  a.href = url; a.download = filename; a.click();
  URL.revokeObjectURL(url);
}
$('export-json').addEventListener('click', () => {
  if (!docs.length) { showError('Nothing to export — the batch is empty.'); return; }
  download('docextract-export.json', JSON.stringify(toJSONExport(docs), null, 2), 'application/json');
});
$('export-csv').addEventListener('click', () => {
  if (!docs.length) { showError('Nothing to export — the batch is empty.'); return; }
  download('docextract-summary.csv', toCSVExport(docs), 'text/csv');
});

// Confidence threshold is referenced for documentation parity with the core.
void LOW_CONFIDENCE;

loadSamples();

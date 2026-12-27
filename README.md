# DocExtract Studio

**Invoice extraction and validation in your browser.** Paste or upload invoices, purchase
orders and delivery notes; DocExtract Studio extracts the vendor, GSTIN, dates, line items
and CGST/SGST/IGST breakdown with a per-field confidence score and source snippet, validates
the maths and tax rules, flags duplicates across the batch, routes doubtful fields to a human
review queue, and exports JSON or CSV.

> **Rule-based extraction in your browser — no server, no API keys.** Everything runs
> client-side in vanilla JavaScript. Your documents never leave the tab.

Part of [Kush Jain's portfolio](https://kushrj.github.io) — Data Scientist working on
production GenAI (LLM document/ticket triage, RAG chatbots, reporting automation).
DocExtract Studio is the zero-cost, static-site distillation of a document-intelligence
pipeline: extract → validate → human review → export, with the OCR/LLM layers honestly
swapped for deterministic rules so it can run anywhere for free.

## The problem

Accounts-payable teams still re-key invoice data by hand, and the expensive failures are
quiet ones: line items that don't sum to the subtotal, tax computed on the wrong base, a
due date before the invoice date, an invalid GSTIN, or the same invoice submitted twice and
paid twice. The fix in production is never "trust the extraction" — it is extraction **plus**
a validation engine **plus** a review queue for everything the machine is unsure about.
This app implements that full loop and shows its working: every field carries a confidence
score and the exact text it came from.

## Features

- **Bring your own documents** — upload multiple `.txt` / `.md` / `.csv` files or paste
  document text; or explore the bundled fictional sample batch (6 documents, embedded in
  JS so it works instantly, including from `file://`).
- **Structured extraction** — vendor, GSTIN, document type/number, invoice and due dates,
  currency, line items (description / qty / rate / amount), subtotal, CGST/SGST/IGST
  amounts and rates, and total. Indian number grouping (₹1,00,000) and DD/MM/YYYY dates
  are handled natively.
- **Confidence + provenance** — every field shows a confidence score (explicit label >
  structural pattern > header guess > computed fallback) and the source snippet it was
  extracted from.
- **Validation engine** — eight named rules with pass / warn / fail:
  required fields present · GSTIN format (15-char state-code + PAN structure) ·
  line items sum to subtotal · qty × rate = amount per line ·
  tax maths (rate × taxable value) · total reconciliation (subtotal + tax = total) ·
  due date on/after invoice date · duplicate detection across the batch.
- **Review queue with inline correction** — low-confidence or failed fields are listed
  with their reason and source; correct a value and validation re-runs immediately,
  updating the document's status and the batch dashboard live.
- **Batch dashboard** — documents processed, auto-approve rate (% passing every rule
  untouched), fields needing review, total value extracted, and a document list with
  status badges (Auto-approved / Needs review / Failed validation). Click to inspect.
- **Deliberately messy samples** — one invoice with five planted errors (bad GSTIN,
  line items ≠ subtotal, wrong tax, unreconciled total, due date before invoice date),
  one duplicate of another sample (same invoice number + GSTIN), and a delivery note
  with no tax breakdown or due date (warns, doesn't fail).
- **Export** — full structured JSON (fields with confidence/source, taxes, line items,
  validations, review queue, corrections) and a one-row-per-document CSV summary.
- **Production polish** — input validation with friendly errors (wrong file type, oversize
  or empty files, invalid correction values), empty states, responsive layout,
  keyboard-accessible controls with labels, focus styles and `aria-live` status regions,
  and semantic HTML throughout.

## Honest technique notes

| Piece | Technique | Limitation |
| --- | --- | --- |
| Field extraction | Labelled-field regexes + header heuristics | Unlabelled or unusually worded documents score lower / miss fields — by design they land in the review queue |
| Line items | Four structural patterns: pipe columns, `qty × rate = amount`, CSV rows, whitespace columns | Free-form or multi-line item descriptions are not parsed |
| GSTIN check | Format validation: state code (01–38, 97) + PAN pattern + entity + `Z` + checksum character position | The checksum digit itself and live registration status are **not** verified |
| Confidence | Deterministic heuristic based on how the value was found | Not a calibrated probability — a triage signal, not a guarantee |
| Validation | Exact arithmetic with ₹1 / 0.5% rounding tolerance | Assumes tax is charged on the stated subtotal; discounts, round-off lines and reverse-charge cases will warn/fail for human review |
| Duplicates | Same document number + GSTIN seen earlier in the batch | Cross-batch / historical duplicate checks need a database |
| Overall | **Rules and regex — not an LLM, no OCR** | Input must already be text; scanned PDFs/images are out of scope for the static demo |

## Architecture

Pure logic is separated from DOM code so extraction and validation are unit-testable in
Node with no browser and no build step.

```mermaid
flowchart LR
    subgraph Input
        A[Upload .txt/.md/.csv] --> P
        B[Paste document text] --> P
        C[Bundled sample batch<br/>embedded in JS] --> P
    end
    subgraph Core["js/extract-core.js — pure, tested"]
        P[extractDocument<br/>labels + line-item patterns] --> V[validateBatch<br/>8 named rules + duplicates]
        V --> R[reviewQueue<br/>low-confidence / failed fields]
        R --> F[applyCorrection<br/>human fix, confidence 1.0]
        F --> V
        V --> S[batchSummary<br/>auto-approve rate etc.]
        V --> X[toJSONExport / toCSVExport]
    end
    subgraph UI["Browser UI"]
        APP[js/app.js<br/>DOM wiring, state, export] --> DOM[Dashboard · document list<br/>field table · rules · review queue]
    end
    Core --> APP
```

```
docextract-studio/
├── index.html                  # semantic page shell
├── css/styles.css              # dark portfolio theme, amber/orange accents
├── js/
│   ├── extract-core.js         # pure logic: parsing, extraction, validation, export
│   ├── sample-data.js          # 6 bundled fictional documents (embedded, no fetch)
│   └── app.js                  # DOM wiring, state, corrections, download export
├── tests/
│   └── extract-core.test.js    # node --test unit tests
├── package.json                # type: module; test/start scripts; zero dependencies
└── LICENSE                     # MIT
```

## Run locally

No build step and no dependencies. ES modules just need to be served over HTTP
(the sample batch itself also works from `file://` in browsers that allow module scripts
there; a local server is the reliable route):

```bash
git clone https://github.com/KushRJ/docextract-studio.git
cd docextract-studio
python3 -m http.server 8000
# then open localhost:8000 in your browser
```

## Tests

```bash
node --test
```

26 tests cover Indian/Western money parsing, date parsing (ISO, DD/MM/YYYY, month names,
impossible dates), GSTIN validation (valid, wrong length, bad PAN structure, unknown state
code), field-by-field extraction from each sample document, every validation rule passing
on the clean samples and failing on the planted-error sample, duplicate detection,
correction → re-validation (fixing the total / GSTIN / due date / tax amounts clears the
corresponding rules), batch summary maths, and the JSON/CSV export shapes.

## Deploy to GitHub Pages

This is a plain static site — GitHub Pages serves the repository root directly from the
branch. No build step and no GitHub Actions workflow are needed or used:

1. Push this repository to GitHub (e.g. `KushRJ/docextract-studio`).
2. In the repository, go to **Settings → Pages**.
3. Under **Build and deployment → Source**, choose **Deploy from a branch**.
4. Select branch **`main`** and folder **`/ (root)`**, then **Save**.
5. The site appears at `https://kushrj.github.io/docextract-studio/` within a minute or two.

## Privacy

All processing happens client-side in your browser tab. There are no network calls, no
analytics, no storage and no API keys; uploaded files are read with the browser File API
and never transmitted. Closing the tab discards everything. The bundled sample documents
are entirely fictional (invented vendors, GSTINs and amounts).

## Limitations

- Text in, structured data out: no OCR, so scanned invoices/PDFs must be converted to text
  first (see roadmap).
- Extraction is pattern-based; novel layouts degrade to lower confidence and the review
  queue rather than failing silently — but they do need that human pass.
- GSTIN validation is format-only (no checksum verification, no registry lookup).
- Tax validation assumes tax on the stated subtotal; multi-rate line items, discounts,
  TCS/TDS, round-off and reverse-charge invoices are flagged for review instead of being
  modelled.
- Duplicate detection is within the current batch only.

## Roadmap — the production upgrade path

1. **OCR + layout understanding** — Azure Document Intelligence (or AWS Textract / Google
   Document AI) prebuilt invoice models to turn scanned PDFs/images into text with
   bounding boxes, feeding the same validation engine.
2. **LLM extraction layer** — schema-constrained LLM extraction (JSON mode / function
   calling) for layouts the rules miss, with the rule-based extractor as a deterministic
   cross-check; disagreements route to review. This mirrors the LLM triage/extraction
   systems this demo is distilled from.
3. **GSTIN verification** — checksum algorithm plus GST portal / API lookup for live
   registration status and legal-name matching against the vendor master.
4. **Human-in-the-loop at scale** — persisted review queue with assignment, SLAs,
   correction analytics feeding back into extraction rules/prompts, and an audit trail.
5. **ERP integration** — three-way matching against purchase orders and goods-receipt
   notes, duplicate checks against payment history, and posting approved invoices to
   Tally/SAP/Zoho Books via API.
6. **Batch ingestion** — email-inbox and folder watching, queue-based processing, and
   auto-approve thresholds tuned per vendor based on historical accuracy.

## License

MIT — see [LICENSE](LICENSE).

# AI Order-to-Cash Automation: Solution Plan

Nov 10, 2026 · @blab

This plan automates the path from emailed purchase orders to invoiced sales orders, check and cash receipts, and cleared AR, with AI doing the reading and keying and humans approving every step that touches money.

## At a glance

Orders flow in from email, through AI and a human check, into your database and the legacy system; payments and deposits feed the same AR ledger, with controls watching all of it.

&#91;embedded content: order-to-cash flow · 4 lanes, 2 human approval gates\]

## Module 1: Email intake and mixed PO formats

Every inbound PO is captured once, classified by format, and routed to the cheapest extractor that reaches the confidence threshold, with an LLM as the fallback for anything unusual.

**Intake.** Use the Gmail API with a dedicated PO mailbox or label (for example `PO-Inbox`). Prefer Pub/Sub push notifications on `users.watch` over polling, and keep a `historyId` checkpoint so no message is missed after downtime. Store the raw message (EML), every attachment and a SHA-256 hash first, before any processing, so nothing is lost and duplicates are caught.

**Format handling, cheapest path first:**

| Format | Extraction path | Notes |
| --- | --- | --- |
| Structured Excel / CSV | Deterministic parser with per-customer column mapping | Fastest, near 100% when the template is stable |
| Text-based PDF | Text and table extraction, then LLM maps fields to schema | Per-customer template cache |
| Scanned PDF / photo / screenshot | OCR (layout-aware), then LLM field mapping | Lower confidence, always route to human review |
| PO typed in the email body | LLM extraction with strict JSON schema | Common for small customers |
| Multiple POs or revisions in one email | Split by document, link revisions to the original PO number | Detect "amended" and "cancel" wording |
| Unknown or new customer layout | LLM-first extraction, human confirms, save as new template | Each confirmed PO improves future accuracy |

**Why a hybrid.** Deterministic templates are cheap and predictable for repeat customers. The LLM handles the long tail and new layouts. Customer-specific learned mappings (customer SKU to your SKU, unit-of-measure conversions, ship-to aliases) are stored and reused, so the system gets cheaper and more accurate over time.

**Output of this module** is a normalized `PO_DRAFT` with header (customer, PO number, date, ship-to, terms, delivery date), line items (customer SKU, description, qty, UOM, price), the source file reference, and a confidence score per field.

## Module 2: Sales order build, validation and review

The AI never posts a sales order on its own judgment: it builds a draft, scores it, and either auto-passes it under strict rules or sends it to a human queue with the problems highlighted.

**Draft build.** Match the customer (email domain, sender, tax ID, PO header), resolve each line to an internal SKU, convert units of measure, apply the customer's price list and terms, and check stock availability against the inventory system.

**Validation checks before anything is queued for keying:**

- Duplicate PO number from the same customer (hash plus business-key match)
- Price differs from the contract or price list beyond a set tolerance
- Quantity above credit limit headroom or above normal order size for that customer
- Unknown SKU, unit mismatch, or discontinued item
- Ship-to or bill-to not on file
- Customer over limit or past due, so credit hold applies

**Review queue.** A simple web UI shows the original document on the left and the extracted order on the right, with low-confidence fields highlighted. The reviewer approves, edits or rejects. Every edit is logged and fed back as a correction so the same mistake is not repeated.

**Auto-approve policy (optional, later phase).** Orders from trusted customers, with every field above the confidence threshold, no validation flags, and a value under a set ceiling, may skip review. Start with 100% human review and relax it only with measured accuracy data.

**On approval** the order is written to your own database as the system of record, the inventory reservation and AR exposure are updated, and a job is created for the legacy-system bot (Module 3).

## Module 3: Bots that key orders into the legacy system

Where the supplier or third-party system has no API, a bot drives its UI like a trained clerk, but only from approved orders, with every step recorded and every result verified by reading the screen back.

**Approach, in order of preference:**

1. **Check for any back door first.** Ask the vendor about import files (CSV/EDI/flat-file drop), a scheduled import job, ODBC or a reporting database, or a batch upload screen. One import template beats any bot and is far more stable.
2. **Deterministic UI automation (Playwright for web, or a Windows UI automation tool for desktop apps).** Scripted selectors and field maps per screen. Fast, cheap and repeatable. This is the main path.
3. **AI vision fallback.** When a screen changes or a selector fails, an AI computer-use agent can locate fields from screenshots and finish or repair the step. Use it as a fallback and a self-healing aid, not as the primary path, because it is slower, costs more and is less predictable.

**Safety design (this is what makes it trustworthy):**

- **Job queue with idempotency keys.** One approved order is one job; a retry never creates a second order. Before keying, the bot searches the legacy system for the PO number.
- **Dedicated bot account** with the least privilege needed, its own login, and no ability to delete or approve.
- **Verify after save.** The bot reads back the saved document number and totals, compares them with the approved draft, and stores the legacy document number against the order.
- **Screenshot and step log** for each job as an audit trail, with sensitive fields masked.
- **Stop on doubt.** Any unexpected popup, mismatch or timeout halts the job and sends it to a human, never a guess.
- **Run window and rate limits** so bots do not compete with staff for the same licenses or sessions.
- **Dry-run mode** that fills the form but does not save, used for testing and for every new screen version.

**Result:** the legacy database gets the same data a human would have typed, with a verified match back to your own record.

## Module 4: Check capture, deposit batching and deposit slips

Agents and cashiers scan or photograph each check at receipt; the system reads it, tracks its status until deposit and cleared funds, and prints the bank-specific deposit slip by batch.

**Capture.** A mobile or desktop scan flow lets the agent photograph the check (front and back). OCR and AI read the bank, check number, date, payee, amount in figures and in words, and the MICR line (account and routing details). The agent confirms or corrects, and the image is stored with a hash.

**Checks on read:**

- Amount in figures versus in words mismatch
- Stale-dated (over the bank's validity period) or post-dated
- Payee does not match the company name or accepted aliases
- Duplicate check number and bank for the same customer
- Missing signature or alterations flagged for human eyes

**Check lifecycle**, tracked per check: Received, Verified, In vault, Batched for deposit, Deposited, Cleared, or Bounced/Returned. Cash follows a shorter path: Received, Counted, Batched, Deposited. Each status change records who, when and where.

**Deposit planning.** The system lists which items are due for deposit, grouped by depositing bank and account, with post-dated checks held until their date. It builds a batch, shows the control total against the sum of the items, and lets a cashier adjust before closing the batch.

**Deposit slip printing.** Each bank and account gets a slip template that reproduces that bank's format (field positions, check listing, totals, cash breakdown by denomination). Templates are configured once per bank using a sample slip, rendered to PDF for printing, and previewed before print. Reprints are logged.

**Reconciliation.** When the bank statement or online banking export arrives, deposited batches are matched to credits. A bounced check reverses the payment application and reopens the invoice, which routes to a human.

## Module 5: Payment-to-invoice matching and AR clearing

AR is reduced only by a verified payment that a human has approved; the AI proposes the invoice match, it never clears a balance by itself.

**Matching logic, strongest signal first:**

1. Reference on the check stub, remittance advice or deposit note that names invoice numbers
2. Exact amount equal to one open invoice or a combination of the customer's open invoices
3. Customer's payment history and terms (oldest invoice first, or the customer's usual pattern)
4. Partial payment, overpayment or short payment: proposed as partial application, unapplied credit or a short-pay flag with a reason code

Each proposal carries a confidence score and a plain-language reason ("matches INV-1042 and INV-1049 exactly, total 48,300.00").

**Approval flow.** The cashier or accountant sees the payment, the proposed invoices, the resulting new balance and the evidence side by side, then approves, edits or rejects. Posting is a single transaction, so the payment record, invoice settlement and customer ledger update together, or none do.

**Rules that protect the books:**

- A payment must be in status Verified before any application; unverified items stay unapplied
- Checks count as received but not cleared; the policy decides whether a balance is relieved on receipt or on clearing, and a bounce reverses the application
- Four-eyes approval above a set amount, and the person who encoded the payment cannot be the one who approves it
- Nothing is edited in place: corrections post as reversing entries with a reason
- Customer statement and aging report are recomputed from the ledger, never typed over

**Customer account integration.** Each customer has a ledger of invoices, payments, credit memos and unapplied cash, an aging view, and credit limit usage. The sales order check in Module 2 reads this ledger, so a customer who is over limit or past due is flagged before a new order is keyed.

## Module 6: Anomaly detection and data reliability

Reliability comes mostly from hard rules and reconciliation; AI adds a second layer that notices what the rules did not anticipate and explains it in plain words.

| Layer | What it does | Example finding |
| --- | --- | --- |
| Hard rules | Deterministic checks that block or flag | Duplicate PO, price off contract, payment above invoice balance |
| Cross-system reconciliation | Compares your database to the legacy system and the bank | Order approved here but missing there; deposit total differs from batch total |
| Statistical outliers | Compares to each customer's own history | Order 5x the usual size; new ship-to; unusual payment timing |
| AI review | Reads a flagged item and writes a short explanation and suggested action | "Same check number used by this customer in March for a different amount" |
| Integrity and audit | Tamper-evident history | Edited record without a reversing entry |

**Scheduled controls:**

- Daily: orders approved but not keyed, keyed but not confirmed, and stuck jobs
- Daily: unapplied payments older than a set number of days, and checks held too long
- Weekly: AR aging versus ledger total, inventory movement versus order totals
- Per batch: deposit control total versus item sum, and bank credit versus batch

**Alerts** go to a single exceptions inbox with severity, owner and age, so problems are worked rather than discovered at month-end.

**Security and compliance.** Role-based access with separation of duties, an append-only audit log of every AI action and every human decision, encryption of check images and bank details, retention rules, and Data Privacy Act (RA 10173) handling for customer data. Prompts and model outputs that touch financial data are logged for review, and the AI is given only the fields it needs.

## Tech stack and core data model

The stack below is a suggestion that fits a solo developer working with Claude Code; swap any item for what the client already runs.

| Layer | Suggested choice | Reason |
| --- | --- | --- |
| Database | PostgreSQL (Supabase or self-hosted) | Transactions, row-level security, JSON for raw extractions |
| Backend / API | Node.js (TypeScript) or Python FastAPI | Strong libraries for parsing and queues |
| Job queue | BullMQ (Redis) or pg-boss | Retries, idempotency, scheduling, per-job logs |
| Email | Gmail API with Pub/Sub push | Near real-time, no polling gaps |
| File storage | S3-compatible bucket, encrypted | Raw emails, attachments, check images |
| Extraction | Deterministic parsers plus Claude (structured JSON output) | Cheap for known formats, flexible for new ones |
| OCR | Layout-aware OCR service, with Claude vision as fallback | Scans, photos, checks |
| Legacy bots | Playwright (web) or Windows UI automation (desktop), with AI vision fallback | Deterministic first, self-healing second |
| Review UI | React web app, mobile-friendly for check scanning | Agents scan on phones in the field |
| PDF output | Server-side PDF rendering from per-bank templates | Deposit slips, statements |
| Observability | Structured logs, job dashboard, alerting | Exceptions are visible the same day |

**Core entities:** Customer, CustomerAlias, SKUMapping, EmailMessage, Attachment, PODraft, SalesOrder, SalesOrderLine, LegacySyncJob, Invoice, Payment, Check, DepositBatch, DepositSlipTemplate, PaymentApplication, CustomerLedgerEntry, ReviewTask, AuditEvent, AnomalyFlag.

**Design principles:**

- Your own database is the system of record; the legacy system is a verified downstream copy.
- Every record keeps a pointer to its source (email, attachment, check image).
- State machines for orders, checks and payments, so illegal jumps are impossible.
- Money is stored as integer centavos with an explicit currency; no floating point.
- Ledger entries are append-only; corrections are reversals.

## Phased roadmap

Build in the order money flows: orders first, then the legacy bot, then checks and deposits, then payment matching, and only then relax any review.

&#91;embedded content: phased roadmap · 6 phases, 6 gates\]

## Risks and fallbacks

| Risk | Impact | Fallback |
| --- | --- | --- |
| AI misreads a PO line (qty, price, UOM) | Wrong order shipped or billed | Human review of every order at launch; field-level confidence; correction feedback loop |
| Legacy UI changes after an update | Bot breaks or keys wrong field | Dry-run tests after each vendor update; verify-after-save; stop on mismatch; AI vision repair |
| Duplicate order keyed by retry | Double shipment or invoice | Idempotency key plus search by PO number before keying |
| Payment applied to the wrong invoice | AR misstated, customer disputes | Approval required; evidence shown; reversal entries only |
| Bounced check after balance relieved | Overstated collections | Clear on bank confirmation, or auto-reverse and flag on return |
| Vendor prohibits automated UI use | Contract or support risk | Confirm license terms; prefer an import file; use a dedicated bot account |
| Customer data and bank details leak | Legal and trust exposure | Encryption, least privilege, audit log, masked logs, retention limits |
| Over-trusting AI | Silent errors accumulate | Accuracy dashboard; relax review only per customer, with measured results |

## Assumptions and open questions

These assumptions drive the plan; correct any that are wrong and the scope shifts accordingly.

- Your own system (not the legacy one) becomes the system of record for orders, payments and AR.
- The legacy system is web or desktop with a usable UI and a dedicated login can be issued for the bot.
- POs arrive in one or a few company mailboxes on Google Workspace or Gmail.
- Currency is PHP and tax treatment (VAT, withholding) follows the existing invoicing setup.
- Every order and every payment is human-approved in the first release.

**Open questions to settle before build:**

- [ ] What is the legacy system (product, version, web or desktop), and does it offer any import file, EDI or database access?
- [ ] Roughly how many POs and checks per day, and how many distinct customer PO layouts?
- [ ] Does the client invoice from your system or from the legacy one?
- [ ] Which banks and deposit slip formats must be supported at launch?
- [ ] Is AR relieved on check receipt or only on clearing?
- [ ] Who approves orders and payments, and at what amount thresholds?
- [ ] Are there sample POs (10 to 20 per top customer) and sample slips we can use to build and test?

## Enhanced master prompt for Claude Code

Paste this as the starting brief; it carries the scope, the controls and the order of work so the build runs start to finish with only the open questions above needing answers.

```markdown
ROLE
You are the lead engineer building an AI-assisted Order-to-Cash system for a Philippine distribution client. Work autonomously from start to finish. Keep a running task list, verify each piece before calling it done, and end with a short summary: what was built, assumptions made, decisions still open.

GOAL
Automate: (1) emailed purchase orders -> sales orders, (2) keying approved orders into a legacy system that has no API, (3) check and cash receipt capture with deposit slip printing, (4) payment-to-invoice matching and AR clearing, (5) anomaly detection. Humans approve every step that moves money or posts a record.

NON-NEGOTIABLE RULES
- Our database is the system of record; the legacy system is a verified downstream copy.
- AI proposes, humans approve. No AR balance changes without a verified payment and human approval.
- Idempotent jobs: one approved order = one legacy document; search by PO number before keying.
- Append-only ledger; corrections are reversing entries. Money as integer centavos.
- Every record links to its source (email, attachment, check image). Full audit log of AI actions and human decisions.
- Stop on doubt: unexpected screen, mismatch or low confidence -> human queue, never a guess.
- Least-privilege bot account; encrypt check images and bank data; comply with RA 10173.

MODULES (build in this order)
1. Gmail intake: Gmail API + Pub/Sub push, historyId checkpoint, store raw EML + attachments + hash, dedupe.
2. Extraction: route by format (Excel/CSV parser, text PDF, OCR for scans, email body) with per-customer templates; LLM structured-JSON fallback; per-field confidence; SKU/UOM/ship-to alias mapping learned from corrections.
3. Sales order draft + validation: duplicate PO, price tolerance, credit limit/hold, unknown SKU, stock check. Review UI with source document beside extracted data; log every edit.
4. Legacy bot: first look for an import file/EDI/DB route; otherwise Playwright or Windows UI automation with field maps, dry-run mode, verify-after-save readback, screenshot step log, AI-vision repair as fallback only.
5. Check/cash capture: mobile scan, OCR + MICR read, checks on amount mismatch, stale/post-dated, payee, duplicates; status lifecycle; deposit batching by bank/account; per-bank deposit slip PDF templates with control totals; bounce handling.
6. Payment application: propose invoice matches (references, exact amounts, combinations, history), show evidence and resulting balance, approve/edit/reject, atomic posting, four-eyes above threshold.
7. Controls: cross-system reconciliation, outlier detection against customer history, daily exception reports, exceptions inbox with severity and owner.

DELIVERABLES PER MODULE
Schema migrations, service code, tests (unit + fixture-based extraction tests with real sample POs + bot dry-run tests), seed data, a short runbook, and a measured accuracy report on the sample set.

START BY
Reading the open questions in the plan, choosing the most reasonable default for each, stating the choice in one line, and proceeding. Ask me only when a decision is costly to reverse or blocks progress.
```

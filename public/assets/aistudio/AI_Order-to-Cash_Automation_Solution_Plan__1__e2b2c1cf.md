# AI Order-to-Cash Automation: Solution Plan

Nov 10, 2026 · @blab

This plan automates the path from emailed purchase orders to invoiced sales orders, check and cash receipts, and cleared AR, with AI doing the reading and keying and humans approving every step that touches money.

## At a glance

Orders flow in from email, through AI and a human check, into your database and the legacy system; payments and deposits feed the same AR ledger, with controls watching all of it.

&#91;embedded content: order-to-cash flow · 4 lanes, 2 human approval gates\]

## Lifecycle and system ownership

Every order and payment moves through fixed states, and every fact has one owner, so the two systems are reconciled by rule instead of by argument.

**Order states:**

1. Received: email and files stored
2. Extracted: PO draft with confidence scores
3. In review: flags shown to the reviewer
4. On credit hold (only if flagged): a manager releases or rejects; nothing is reserved or keyed meanwhile
5. Approved: stock reserved with an expiry date
6. Queued: waiting for the legacy-entry bot
7. Keyed and confirmed: legacy document number saved against the order
8. Picked and dispatched: warehouse and trip assigned
9. Delivered: proof of delivery captured
10. Invoiced: AR increases here, not before
11. Paid and closed

Side paths: Rejected, Cancelled, Failed keying (back to a human), and Amended (a revised PO creates a new version that needs approval again and updates or cancels the keyed legacy order).

**Payment states.** The item itself: Received, Verified (details read, validity checks passed, confirmed by the cashier), Batched, Deposited, Cleared, or Returned. Its application to invoices is separate: Proposed, Approved, Posted, or Reversed. A bounce reverses the application and reopens the invoices.

**Who owns each fact:**

| Fact | Owner | Check on the other side |
| --- | --- | --- |
| Customers, SKUs, price lists, credit limits | Our database | Bot compares against the legacy screens before keying; daily difference report |
| PO source and order approval | Our database | None needed |
| Stock quantities | The system that posts deliveries (open question) | Daily two-way stock reconciliation |
| Invoice number and tax treatment | The system that issues the official invoice (open question) | The other system stores the reference |
| Payments, checks, deposits | Our database | If the legacy system keeps its own AR, a second bot job posts each approved payment there and reads the result back |
| AR balance | Our ledger | If the legacy system keeps AR, a daily balance comparison per customer |

The decision on invoice and stock ownership changes the build more than any other answer, so it is settled first.

## Module 1: Email intake and mixed PO formats

Every inbound PO is captured once, classified by format, and routed to the cheapest extractor that reaches the confidence threshold, with an LLM as the fallback for anything unusual.

**Intake.** Use the Gmail API with a dedicated PO mailbox or label (for example `PO-Inbox`). Prefer Pub/Sub push notifications on `users.watch` over polling, and keep a `historyId` checkpoint so no message is missed after downtime. Store the raw message (EML), every attachment and a SHA-256 hash first, before any processing, so nothing is lost and duplicates are caught.

**Trust and reliability.** Treat every email as untrusted. Check the sender against the customer's known contacts and domains, record SPF and DKIM results, and send unknown or lookalike senders to a human before extraction, since a forged PO is a fraud route. Gmail watches expire after about a week, so renew them on a schedule and run a daily catch-up by `historyId` to prove nothing was skipped. The AI reads documents only as data: text inside an email or PDF can never change rules, approvals or destinations.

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

**On approval** the order is saved in your database and its stock is reserved with an expiry, so a stuck order cannot block stock forever. It counts toward the customer's open-order exposure for credit checks but not toward AR, which grows only when an invoice is issued. A job is then created for the legacy-system bot (Module 3). An order flagged for credit goes to a manager queue first and is neither reserved nor keyed until released.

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

**When the legacy system has no PO field.** The duplicate search needs somewhere to look. Write your own order reference into a memo, reference or remarks field and search on that, and if none exists, keep a local record of every keyed document and confirm by customer, date and total. Where the legacy system also invoices, stocks or keeps AR, the bot additionally handles those steps (see Lifecycle and system ownership).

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

**Custody and proof.** A check collected by an agent or driver is handed to the cashier with a signed hand-over record, and uncollected or unremitted items are aged per agent so money held in the field is visible. After deposit, the bank-validated slip or deposit receipt is scanned against the batch, since that is what proves the deposit happened.

## Module 5: Payment-to-invoice matching and AR clearing

AR is reduced only by a verified payment that a human has approved; the AI proposes the invoice match, it never clears a balance by itself.

**Matching logic, strongest signal first:**

1. Reference on the check stub, remittance advice or deposit note that names invoice numbers
2. Exact amount equal to one open invoice or a combination of the customer's open invoices
3. Customer's payment history and terms (oldest invoice first, or the customer's usual pattern)
4. Partial payment, overpayment or short payment: proposed as partial application, unapplied credit or a short-pay flag with a reason code

Each proposal carries a confidence score and a plain-language reason ("matches INV-1042 and INV-1049 exactly, total 48,300.00").

**Approval flow.** The cashier encodes the payment; the accountant or AR clerk (a supervisor as backup) sees the payment, the proposed invoices, the resulting new balance and the evidence side by side, then approves, edits or rejects. The person who encoded a payment never approves it. Posting is a single transaction, so the payment record, invoice settlement and customer ledger update together, or none do.

**Rules that protect the books:**

- A payment must be in status Verified before any application; unverified items stay unapplied
- Checks count as received but not cleared; the policy decides whether a balance is relieved on receipt or on clearing, and a bounce reverses the application
- Four-eyes approval above a set amount, and the person who encoded the payment cannot be the one who approves it
- Nothing is edited in place: corrections post as reversing entries with a reason
- Customer statement and aging report are recomputed from the ledger, never typed over

**Customer account integration.** Each customer has a ledger of invoices, payments, credit memos and unapplied cash, an aging view, and credit limit usage. The sales order check in Module 2 reads this ledger, so a customer who is over limit or past due is flagged before a new order is keyed.

**Withholding tax and short payments.** Corporate customers often pay net of creditable withholding tax and send a BIR Form 2307 later. A payment that is short by the expected withholding is flagged with that reason, the withholding is carried as a receivable credit until the certificate arrives, and the invoice is fully cleared only when the 2307 is received. Other short-pay causes (damage, returns, disputes) take their own reason codes and route to the accountant.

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

**AI safety.** Documents and emails are untrusted input, so the model gets no tools that can approve, post or send money, only structured outputs that deterministic code then validates. Extracted values are re-checked against master data (customer, SKU, price, credit) in code, and any model failure falls back to the human queue, never to an auto-approval.

## Module 7: Users, roles and portals

One platform, one login, and a portal per role: each person sees only the screens, customers, amounts and actions their job needs, and the system enforces who may approve what.

| Role | Portal home | Can do | Cannot do |
| --- | --- | --- | --- |
| Owner / CEO | Executive dashboard | Sales, collections, AR aging, cash position, exceptions summary, approval of policy and high-value items; drill into any record (read-only by default) | Edit transactions; key orders or payments |
| Manager | Operations and approvals | Approve orders and payments above supervisor limits, assign work, see team performance, resolve exceptions, manage price and credit exceptions | Approve their own entries |
| Supervisor | Team queue | Review flagged orders, approve within limit, reassign tasks, approve check holds and release for deposit | Change price lists, credit limits or user roles |
| Encoder | Review and keying queue | Correct AI-extracted orders, add missing master data requests, handle bot failures, re-submit jobs | Approve their own work; post payments |
| Cashier | Cash and checks desk | Scan checks, record cash, build and print deposit batches and slips, encode payments for approval | Approve payment application; edit invoices |
| Agent / salesperson | Mobile field portal | Scan or photograph checks collected, submit remittances, see own customers' balances, order status and statements, submit orders | See other agents' customers; apply payments |
| Accountant / AR clerk | AR workspace | Review proposed payment matches, post approved applications, handle short-pays, credit memos, bank reconciliation | Create orders; change roles |
| Admin | Administration console | Users, roles, bank and slip templates, customer and SKU mappings, mailbox and bot settings, integrations, audit log search | Approve business transactions (separation of duties) |
| Auditor (optional) | Read-only audit view | Full read access to records, audit log and AI decisions | Any change |
| Customer (optional, later) | Customer self-service portal | Own statements, open invoices, payment history, PO status, PO upload | Anything outside their own account |

**Access model.** Role-based permissions plus scope rules: by branch or warehouse, by agent-to-customer assignment, by team, and by amount limit. Permissions are defined as actions (view, create, approve, reverse, export) per object (order, payment, check, deposit, customer, report) so new roles are configuration, not code.

**Approval matrix.** Configurable thresholds per document type: for example encoder prepares, supervisor approves up to a limit, manager above it, owner for exceptions. The person who creates or encodes an item can never approve it. Approvers can delegate with start and end dates, and every approval records who, when and from which device.

**Security and accounts:**

- Single sign-on or email login with required two-factor for approvers, cashiers, admins and executives
- Session timeouts, device and IP rules for sensitive roles, immediate deactivation when someone leaves
- Bot and AI service accounts are separate, non-human identities with their own narrow permissions
- Full audit log of logins, views of sensitive data (check images, bank details), exports and every approval
- Check images and bank details masked unless the role needs them

**Work management features every portal shares:**

- Task inbox with status, owner, age and priority; reassignment and escalation when an item sits too long
- Notifications by in-app, email and mobile push (new PO in queue, check ready to deposit, payment awaiting approval, bot job failed)
- Comments and attachments on any order, payment or exception, with @mentions
- Saved filters, search by PO, invoice, check number or customer, and CSV or PDF export subject to role
- Role-specific dashboards, for example encoder throughput and error rate, cashier undeposited checks, agent collections and overdue accounts, manager approval backlog, executive sales versus collections

**Integration.**

- Accounting and ERP: export or sync of invoices, payments and customer ledgers to the client's accounting package (for example ERPNext, where already used) by API or scheduled import file
- Banks: statement import (CSV or BAI-style files, or bank API where offered) for deposit and clearing reconciliation
- Directory and email: Google Workspace sign-in and Gmail mailbox access for intake
- Notifications: email, SMS and push; optional chat alerts for exceptions
- Public API and webhooks for the client's other tools, secured by scoped API keys
- Master data sync: customers, SKUs, price lists and credit limits maintained in one place and shared with the bots

**Build note.** Start with five portals that carry the money flow (Encoder, Cashier, Agent mobile, Accountant, Manager) plus the Admin console, then add the Owner/CEO dashboard as soon as data is flowing; the customer portal and auditor view are later phases.

## Module 8: Branches, warehouses, trucks and multiple suppliers

The system is multi-company-ready from day one: a head office in Davao, a branch in General Santos City, warehouses under each branch, a truck fleet, and many supplier brands (Splash products and others) all run on one data model, with every record tagged by branch and warehouse.

**Organization structure.** Company, then Branch (Davao main office, General Santos, more later), then Warehouse (one or more per branch), then Location/bin if needed. Users, customers, agents, trucks and stock all belong to a branch scope; roles from Module 7 are granted per branch, per warehouse or company-wide.

**Branch-aware behavior:**

- **PO routing.** The AI assigns each incoming PO to the fulfilling branch and warehouse using the ship-to, customer territory, stock availability and delivery area, with the reviewer able to override.
- **Separate queues and approvals per branch**, with the main office seeing everything and consolidated reports.
- **Per-branch cash and banks.** Each branch has its own cashiers, deposit batches, bank accounts and slip formats; AR can be viewed per branch and consolidated.
- **Inter-branch stock transfers** with request, approval, dispatch, in-transit and receipt steps, so stock in a truck is never lost between warehouses.
- **Numbering series per branch** for orders, invoices, receipts and deposit batches.
- **Branch-level legacy-system jobs.** If each branch has its own legacy database or company file, bots run per branch with their own credentials and queues.

**Warehouse and inventory.**

- Stock by warehouse, with reservations on approved orders, available-to-promise, and reorder levels per item per warehouse
- Receiving against supplier deliveries, stock-out against deliveries, adjustments with reasons and approval, and cycle counts
- Batch/lot and expiry tracking where products require it, with first-expiry-first-out picking
- Pick lists, packing and delivery documents generated from approved orders
- Damage, returns and short-delivery handling that feed credit memos in AR

**Multiple suppliers (principals).**

- Supplier master with products, cost prices, terms and lead times; Splash is one supplier among many, never a hard-coded one
- Customer price lists that can differ by supplier brand, branch and customer class, plus promos and discounts per supplier
- Purchase orders to suppliers (manual or suggested from reorder levels and sales velocity), goods receipt, and supplier invoice matching (PO, receipt and invoice)
- Accounts payable by supplier, so the same platform can later cover payables and payment scheduling
- Sales and margin reporting by supplier, brand, branch and agent, which principals often require
- SKU mapping across customers and suppliers, since the same item may carry different codes

**Truck and delivery management.**

- Fleet master: trucks, plate numbers, capacity (weight and volume), registration and insurance dates, maintenance schedule, assigned branch
- Drivers and helpers with licenses and assignments
- **Dispatch planning:** group approved orders into trips by area and truck capacity, suggest the route order, and let the dispatcher adjust; the load list becomes the picking and loading document
- **Trip lifecycle:** Planned, Loading, Dispatched, In transit, Delivered, Returned, Closed, with a stop-by-stop status
- **Proof of delivery:** driver mobile app with delivery receipt signature or photo, quantities delivered, shortages and damages, with optional GPS stamp; the POD triggers invoicing or confirms it and releases AR
- **Cash and check on delivery:** payments collected by drivers or agents enter Module 4 (scan, batch, deposit) and Module 5 (matching), tied to the trip
- **Trip settlement:** at trip close, reconcile goods loaded, delivered and returned against cash and checks turned in
- Fuel, toll and maintenance logs per truck, with cost per trip and per delivery for profitability reports
- Optional GPS tracker or telematics integration for live location and late alerts

**Extra roles and portals for this module:** Warehouse keeper (receiving, picking, counts), Dispatcher (trip planning), Driver/helper (mobile delivery app), Purchasing (supplier POs), and Branch manager (everything within one branch).

**Extra controls:** stock-versus-order mismatches per warehouse, trips with undelivered or unexplained load, cash or checks turned in below expected, trucks over capacity, unusual stock adjustments, and transfers stuck in transit.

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

**Core entities:** Customer, CustomerAlias, SKUMapping, EmailMessage, Attachment, PODraft, SalesOrder, SalesOrderLine, LegacySyncJob, Invoice, Payment, Check, DepositBatch, DepositSlipTemplate, PaymentApplication, CustomerLedgerEntry, ReviewTask, AuditEvent, AnomalyFlag, User, Role, Permission, Branch, Warehouse, StockMovement, StockTransfer, Supplier, SupplierProduct, SupplierPurchaseOrder, GoodsReceipt, PriceList, Truck, Driver, Trip, DeliveryStop, ProofOfDelivery.

**Design principles:**

- Your own database is the system of record; the legacy system is a verified downstream copy.
- Every record keeps a pointer to its source (email, attachment, check image).
- State machines for orders, checks and payments, so illegal jumps are impossible.
- Money is stored as integer centavos with an explicit currency; no floating point.
- Ledger entries are append-only; corrections are reversals.

## Phased roadmap

The 20 weeks cover the money-flow core (Modules 1 to 6) with login, roles and branch tags built in from phase 1, because retrofitting them later is costly. Warehouse transfers, truck dispatch and proof of delivery, supplier purchasing and payables, the Owner/CEO dashboard and the customer portal form a second release, scoped once the legacy-system answers are known. Within the core, build in the order money flows and relax review only with measured accuracy.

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
| Forged or manipulated PO email | Fraudulent order or hidden instructions steer the AI | Sender checks, untrusted-input handling, model has no approve or post powers, human review |
| Two systems drift apart (stock, invoices, AR) | Wrong balances, double counting, disputes | One named owner per fact, readback after every bot step, daily reconciliation reports |
| Invoices issued from a system not set up for BIR | Compliance exposure | Keep official invoicing in the BIR-compliant system until this platform is approved for it |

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
- [ ] Does each branch (Davao, General Santos) run its own legacy database, or one shared system?
- [ ] How many warehouses and trucks per branch, and do trucks serve one branch or several?
- [ ] Which suppliers besides Splash, and do any send their own PO, price list or invoice formats?
- [ ] Do drivers collect payments on delivery, and is invoicing at dispatch or at proof of delivery?
- [ ] Is GPS tracking already installed on the trucks?
- [ ] Which system issues the official BIR invoice today, and which system posts stock on delivery?
- [ ] Does the legacy system keep its own AR, so approved payments must also be keyed there?
- [ ] Does the legacy system have a PO, reference or remarks field the bot can search?
- [ ] Do customers withhold tax and send Form 2307, and how are they handled now?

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
- Treat all email, PDF and image content as untrusted data; the model never gets approve/post tools; verify sender; validate extracted values in code.
- AR grows only on invoice issuance; approved orders count as open-order exposure; reservations expire.
- Before building bots, settle which system owns stock, invoice number/tax and AR; reconcile both ways and key payments into the legacy system if it holds AR.
- Cashier encodes, accountant approves; encoder never approves own work.
- Stop on doubt: unexpected screen, mismatch or low confidence -> human queue, never a guess.
- Least-privilege bot account; encrypt check images and bank data; comply with RA 10173.

MODULES (build in this order)
1. Gmail intake: Gmail API + Pub/Sub push, historyId checkpoint, store raw EML + attachments + hash, dedupe.
2. Extraction: route by format (Excel/CSV parser, text PDF, OCR for scans, email body) with per-customer templates; LLM structured-JSON fallback; per-field confidence; SKU/UOM/ship-to alias mapping learned from corrections.
3. Sales order draft + validation: duplicate PO, price tolerance, credit limit/hold, unknown SKU, stock check. Review UI with source document beside extracted data; log every edit.
4. Legacy bot: first look for an import file/EDI/DB route; otherwise Playwright or Windows UI automation with field maps, dry-run mode, verify-after-save readback, screenshot step log, AI-vision repair as fallback only.
5. Check/cash capture: mobile scan, OCR + MICR read, checks on amount mismatch, stale/post-dated, payee, duplicates; status lifecycle; deposit batching by bank/account; per-bank deposit slip PDF templates with control totals; bounce handling.
6. Payment application: propose invoice matches (references, exact amounts, combinations, history), show evidence and resulting balance, approve/edit/reject, atomic posting, four-eyes above threshold.
7. Users, roles and portals: RBAC plus scope rules (branch, agent-customer, team, amount limit); portals for Owner/CEO, Manager, Supervisor, Encoder, Cashier, Agent (mobile), Accountant, Admin, optional Auditor and Customer; configurable approval matrix with no self-approval and dated delegation; 2FA for approvers; separate bot/AI service identities; task inbox, notifications, comments, role dashboards; integrations (ERP/accounting, bank statements, webhooks, scoped API keys).
8. Branches, warehouses, trucks, suppliers: company > branch (Davao main office, General Santos, more later) > warehouse; every record tagged by branch/warehouse; AI routes POs to the fulfilling branch; per-branch cash, banks, numbering and legacy-bot queues; inter-branch transfers; stock by warehouse with reservations, lots/expiry; multiple suppliers (Splash plus others) with their own price lists, costs, POs, goods receipt and AP; truck fleet, drivers, dispatch planning, trip lifecycle, mobile proof of delivery, cash/check on delivery, trip settlement, costs per trip; extra roles (warehouse keeper, dispatcher, driver, purchasing, branch manager).
9. Controls: cross-system reconciliation, outlier detection against customer history, daily exception reports, exceptions inbox with severity and owner.

DELIVERABLES PER MODULE
Schema migrations, service code, tests (unit + fixture-based extraction tests with real sample POs + bot dry-run tests), seed data, a short runbook, and a measured accuracy report on the sample set.

START BY
Reading the open questions in the plan, choosing the most reasonable default for each, stating the choice in one line, and proceeding. Ask me only when a decision is costly to reverse or blocks progress.
```

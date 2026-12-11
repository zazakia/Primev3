# Prime Choice Marketing ERP — Security Specification (Zero-Trust)

## 1. Core Data Invariants

1. **Email Verification Gate**: Unauthenticated users and users with `email_verified != true` have zero read or write access to any document.
2. **Master Gate Membership**: Single-document reads (`get`), creates, updates, and deletes inside `/workspaces/{workspaceId}/...` verify membership against `/workspaces/{workspaceId}` or `/workspaces/{workspaceId}/members/{uid}` (or verified bootstrap admin `pinoygym@gmail.com`).
3. **Owner & Admin List Isolation**: No `allow list` rule calls `get()` or `exists()`. Every `allow list` enforces `isBootstrapAdmin() || resource.data.ownerUid == request.auth.uid` (and for `members`, `resource.data.uid == request.auth.uid || resource.data.addedByUid == request.auth.uid`).
4. **PII Isolation (Split Collection)**: Email and phone numbers live strictly in `/users/{userId}/private/info` and are readable/writable only by `request.auth.uid == userId` or verified `pinoygym@gmail.com`.
5. **Prevent Self-Assigned Admin/Manager Roles**: Creating `/users/{userId}` as a non-admin cannot assign `role: 'manager'` or `role: 'accountant'`; initial self-registration is locked to `'encoder'` unless authored by verified bootstrap admin.
6. **Temporal & Immutable Field Integrity**: `createdAt` must equal `request.time` on create and remain unchanged on update. `ownerUid` and `workspaceId` must match the caller/path on create and remain immutable on update. `updatedAt` must equal `request.time` on create and update.
7. **Terminal State Locking & Archive Integrity**:
   - `settlementProposals` with `status == 'posted'` are locked against further modification by non-admins.
   - `legacySyncJobs` with `status == 'completed'` are locked against further modification by non-admins.
   - `deliveryTrips` with `status == 'settled'` are locked against further modification by non-admins.
   - `customerLedger` is strictly append-only (`update: if false`, `delete: if isBootstrapAdmin()`).
   - `inboundEmails` preserves raw inbound PO metadata; non-admins may only update trust verification/extraction status fields and cannot delete archived emails.
   - `mappingRules` bounds learned SKU/UOM/ship-to mapping rules per workspace member with strict string lengths.
   - `accessRequests` enforces strict applicant-or-admin PII read isolation (`get`/`list`), locks self-created requests to `status == 'pending'`, and prevents applicants from self-approving.
   - `customers` supports Tier 1 owner/admin edits (full fields including credit limits & agent assignment) and Tier 2 assigned-agent edits (`assignedAgentUid == request.auth.uid`, contact/address/notes only).
   - `agentCollections` and `agentRemittances` lock terminal states (`verified_posted`/`voided` and `verified_received`/`cancelled`) and forbid deletion; list queries are scoped to owner, assigned agent, or bootstrap admin without `get()`/`exists()`.
8. **Path ID & Size Hardening**: Every single-doc `get`, `create`, `update`, and `delete` validates `isValidId()` (`^[a-zA-Z0-9_-]+$`, `size <= 128`), bounds every string and array (`size() <= MAX`), and enforces `keys().hasOnly(...)` / `affectedKeys().hasOnly(...)` to block shadow fields.

---

## 2. The "Dirty Dozen" Attack Payloads (All Must Return `PERMISSION_DENIED`)

1. **Unauthenticated Read Scrape**: Anonymous client performs `list` on `/workspaces/prime_choice_corp/salesOrders` -> **DENIED**.
2. **Unverified Email Spoof**: Caller sets `token.email = 'pinoygym@gmail.com'` with `token.email_verified = false` -> **DENIED**.
3. **Cross-User PII Leak**: Non-admin user `staff_a` performs `get` on `/users/staff_b/private/info` -> **DENIED**.
4. **Privilege Escalation (Self-Assigned Manager)**: New non-admin user `staff_a` writes `/users/staff_a` with `role: 'manager'` -> **DENIED**.
5. **Identity Spoofing on Create**: User `staff_a` creates `/workspaces/prime_choice_corp/salesOrders/so_1` with `ownerUid: 'other_uid'` -> **DENIED**.
6. **Shadow Field Injection**: Member writes a valid sales order with an extra ghost key `isApprovedByAdmin: true` -> **DENIED**.
7. **Timestamp Forgery**: Member creates a sales order with client-supplied `createdAt: '2020-01-01T00:00:00Z'` instead of `request.time` -> **DENIED**.
8. **ID Poisoning / Path Traversal**: Caller writes `/workspaces/prime_choice_corp/customers/bad$id..with..chars` -> **DENIED**.
9. **Terminal State Tampering (Posted Settlement)**: Non-admin modifies `totalAppliedAmount` on a `settlementProposals` doc whose `existing.status == 'posted'` -> **DENIED**.
10. **Append-Only Ledger Tampering**: Non-admin updates or deletes an entry in `/workspaces/prime_choice_corp/customerLedger/{entryId}` -> **DENIED**.
11. **Unbounded Array / Denial-of-Wallet**: Member creates a sales order with `lineItems.size() > 100` or string field exceeding `maxLength` -> **DENIED**.
12. **Orphaned / Unmembered Workspace Access**: Non-member user `outsider` reads or writes inside `/workspaces/prime_choice_corp/bankChecks/chk_1` -> **DENIED**.

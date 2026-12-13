import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const RULES_PATH = path.resolve(process.cwd(), 'firestore.rules');
const BLUEPRINT_PATH = path.resolve(process.cwd(), 'firebase-blueprint.json');
const SPEC_PATH = path.resolve(process.cwd(), 'security_spec.md');

const rulesText = fs.readFileSync(RULES_PATH, 'utf8');
const blueprint = JSON.parse(fs.readFileSync(BLUEPRINT_PATH, 'utf8'));
const specText = fs.readFileSync(SPEC_PATH, 'utf8');

describe('Firestore Zero-Trust Security Rules & Spec Verification', () => {
  it('enforces rules_version = 2 and global default-deny catch-all at top level', () => {
    assert.match(rulesText, /^rules_version\s*=\s*'2';/);
    assert.match(
      rulesText,
      /match\s+\/\{document=\*\*\}\s*\{\s*allow\s+read,\s*write:\s*if\s+false;\s*\}/
    );
  });

  it('requires email_verified == true for authenticated identity checks including bootstrap admin', () => {
    assert.match(
      rulesText,
      /function\s+isEmailVerified\(\)\s*\{\s*return\s+isSignedIn\(\)\s*&&\s*request\.auth\.token\.email_verified\s*==\s*true;\s*\}/
    );
    assert.match(
      rulesText,
      /function\s+isBootstrapAdmin\(\)\s*\{\s*return\s+isEmailVerified\(\)\s*&&\s*request\.auth\.token\.email\s+is\s+string\s*&&\s*request\.auth\.token\.email\.lower\(\)\s*==\s*'pinoygym@gmail\.com';\s*\}/
    );
  });

  it('covers every Firestore collection declared in firebase-blueprint.json', () => {
    const expectedMatchHeaders = [
      'match /users/{userId}',
      'match /private/info',
      'match /workspaces/{workspaceId}',
      'match /members/{memberUid}',
      'match /salesOrders/{orderId}',
      'match /customers/{customerId}',
      'match /bankChecks/{checkId}',
      'match /depositSlips/{slipId}',
      'match /settlementProposals/{proposalId}',
      'match /customerLedger/{entryId}',
      'match /legacySyncJobs/{jobId}',
      'match /deliveryTrucks/{truckId}',
      'match /deliveryTrips/{tripId}',
      'match /stockTransfers/{transferId}',
      'match /inboundEmails/{emailId}',
      'match /mappingRules/{ruleId}',
      'match /inventoryItems/{itemId}',
      'match /inventoryTransactions/{txId}',
      'match /chartOfAccounts/{accountId}',
      'match /journalEntries/{entryId}',
      'match /suppliers/{supplierId}',
      'match /apBills/{billId}',
      'match /apPayments/{voucherId}',
      'match /accountingPeriods/{periodId}',
      'match /accessRequests/{requestId}',
      'match /agentCollections/{collectionId}',
      'match /agentRemittances/{remittanceId}',
    ];

    assert.equal(Object.keys(blueprint.firestore).length, 27);
    for (const header of expectedMatchHeaders) {
      assert.ok(rulesText.includes(header), `Missing match block: ${header}`);
    }
  });

  it('never places get(), getAfter(), exists(), or existsAfter() inside any allow list rule', () => {
    const listRules = [...rulesText.matchAll(/allow\s+list\s*:([^;]+);/g)];
    assert.ok(listRules.length >= 12, 'Expected allow list rules across collections');
    for (const match of listRules) {
      const expr = match[1];
      assert.equal(
        /\b(get|getAfter|exists|existsAfter)\s*\(/.test(expr),
        false,
        `Forbidden DB lookup inside allow list: ${expr}`
      );
      assert.equal(
        /\bisValidId\s*\(/.test(expr),
        false,
        `Forbidden isValidId inside allow list: ${expr}`
      );
      assert.ok(
        expr.includes('resource.data.') || expr.includes('isBootstrapAdmin()'),
        `allow list must evaluate resource.data rather than delegating to client: ${expr}`
      );
    }
  });

  it('enforces server-time temporal integrity and immutable governance fields', () => {
    assert.match(rulesText, /data\.createdAt\s*==\s*request\.time/);
    assert.match(rulesText, /data\.updatedAt\s*==\s*request\.time/);
    assert.match(rulesText, /data\.ownerUid\s*==\s*oldData\.ownerUid/);
    assert.match(rulesText, /data\.workspaceId\s*==\s*oldData\.workspaceId/);
    assert.match(rulesText, /data\.createdAt\s*==\s*oldData\.createdAt/);
  });

  it('isolates PII under /users/{userId}/private/info and prevents privilege escalation on registration', () => {
    assert.match(rulesText, /match\s+\/private\/info\s*\{/);
    assert.match(rulesText, /\(isBootstrapAdmin\(\)\s*\|\|\s*incoming\(\)\.role\s*==\s*'encoder'\)/);
    assert.doesNotMatch(rulesText, /sales_encoder/);
  });

  it('locks terminal financial & logistics states and forbids ledger mutation', () => {
    assert.match(rulesText, /!\(existing\(\)\.status\s+in\s+\['posted',\s*'reversed'\]\)/);
    assert.match(rulesText, /match\s+\/customerLedger\/\{entryId\}[\s\S]*allow\s+update:\s*if\s+false;/);
    assert.match(rulesText, /match\s+\/legacySyncJobs\/\{jobId\}[\s\S]*existing\(\)\.status\s*!=\s*'completed'/);
    assert.match(rulesText, /match\s+\/deliveryTrips\/\{tripId\}[\s\S]*existing\(\)\.status\s*!=\s*'settled'/);
    assert.match(rulesText, /match\s+\/stockTransfers\/\{transferId\}[\s\S]*existing\(\)\.status\s*!=\s*'received'/);
  });

  it('enforces atomic workspace + owner membership creation via existsAfter', () => {
    assert.match(
      rulesText,
      /existsAfter\(\/databases\/\$\(database\)\/documents\/workspaces\/\$\(workspaceId\)\/members\/\$\(request\.auth\.uid\)\)/
    );
  });

  it('keeps security_spec.md Dirty Dozen threat coverage documented', () => {
    for (let idx = 1; idx <= 12; idx++) {
      assert.ok(
        specText.includes(`Payload ${idx}:`) || specText.includes(`${idx}.`),
        `Missing Dirty Dozen documentation item #${idx}`
      );
    }
  });

  it('persists non-PII push-email alert toggles on UserProfile and isolates alertRecipientEmail in UserPrivateInfo', () => {
    const profileProps = Object.keys(blueprint.entities.UserProfile.properties);
    const privateProps = Object.keys(blueprint.entities.UserPrivateInfo.properties);

    for (const key of [
      'salesOrderAlertsEnabled',
      'salesOrderEmailAlertsEnabled',
      'salesOrderBrowserPushEnabled',
      'salesOrderMonitorIntervalMinutes',
    ]) {
      assert.ok(profileProps.includes(key), `Missing ${key} on UserProfile blueprint`);
      assert.ok(rulesText.includes(`'${key}'`), `Missing ${key} in firestore.rules`);
    }

    assert.equal(
      profileProps.includes('alertRecipientEmail'),
      false,
      'PII alertRecipientEmail must NOT live on public UserProfile'
    );
    assert.ok(
      privateProps.includes('alertRecipientEmail'),
      'alertRecipientEmail must live on isolated UserPrivateInfo'
    );
    assert.ok(
      rulesText.includes("isOptionalString(data, 'alertRecipientEmail', 254)"),
      'firestore.rules must validate alertRecipientEmail size <= 254'
    );
  });

  it('validates Milestone 1 inboundEmails, mappingRules, customer credit/price lists, and order lifecycle controls', () => {
    assert.ok(rulesText.includes('function isValidInboundEmail(data)'));
    assert.ok(rulesText.includes('function isValidMappingRule(data)'));
    assert.ok(rulesText.includes("'managerApprovalThreshold'"));
    assert.ok(rulesText.includes("'executiveApprovalThreshold'"));
    assert.ok(rulesText.includes("'creditLimit'"));
    assert.ok(rulesText.includes("'authorizedDomains'"));
    assert.ok(rulesText.includes("'contractPrices'"));
    assert.ok(rulesText.includes("'validationFlags'"));
    assert.ok(rulesText.includes("'statusHistory'"));
    assert.ok(rulesText.includes("'fieldConfidences'"));
    assert.ok(rulesText.includes("'failed_keying'"));
    assert.ok(rulesText.includes("'rejected'"));
  });

  it('enforces Agent Portal access requests, tiered customer edits, and terminal-locked collections & remittances', () => {
    assert.ok(rulesText.includes('function isValidAccessRequest(data, workspaceId, requestId)'));
    assert.ok(rulesText.includes('function isValidAgentCollection(data)'));
    assert.ok(rulesText.includes('function isValidAgentRemittance(data)'));
    assert.ok(rulesText.includes("incoming().status == 'pending'"));
    assert.ok(rulesText.includes("existing().assignedAgentUid == request.auth.uid"));
    assert.ok(rulesText.includes("!(existing().status in ['verified_posted', 'voided'])"));
    assert.ok(rulesText.includes("!(existing().status in ['verified_received', 'cancelled'])"));
  });

  it('keeps every rules helper function within safe CEL AST complexity bounds (<= 35 && operators)', () => {
    const fnRegex = /function\s+(\w+)\s*\([^)]*\)\s*\{([\s\S]*?)\n    \}/g;
    let match: RegExpExecArray | null;
    let checked = 0;
    while ((match = fnRegex.exec(rulesText)) !== null) {
      checked += 1;
      const fnName = match[1];
      const andCount = (match[2].match(/&&/g) || []).length;
      assert.ok(
        andCount <= 35,
        `Function ${fnName} has ${andCount} chained && operators (exceeds safe CEL AST depth limit of 35)`
      );
    }
    assert.ok(checked >= 15, 'Expected to audit all firestore.rules helper functions');
  });

  it('keeps salesOrders create rule comfortably under Firestore 1,000-expression runtime evaluation limit', () => {
    const fns: Record<string, string> = {};
    const fnRegex = /function\s+(\w+)\s*\([^)]*\)\s*\{([\s\S]*?)\n    \}/g;
    let m: RegExpExecArray | null;
    while ((m = fnRegex.exec(rulesText)) !== null) {
      fns[m[1]] = m[2];
    }
    const countExprs = (code: string, depth = 0): number => {
      if (depth > 8) return 0;
      const tokens =
        code.match(/'[^']*'|\b\d+\b|\b[a-zA-Z_]\w*\b|==|!=|<=|>=|&&|\|\||[<>!.\[\]]/g) || [];
      let total = tokens.length;
      for (const name of Object.keys(fns)) {
        const calls = (code.match(new RegExp(`\\b${name}\\s*\\(`, 'g')) || []).length;
        if (calls > 0) total += calls * countExprs(fns[name], depth + 1);
      }
      return total;
    };
    const salesOrderCreateBudget = countExprs(
      'isEmailVerified() && isValidId(workspaceId) && isValidId(orderId) && isValidSalesOrder(incoming()) && hasCreateGovernance(incoming(), workspaceId, orderId) && isWorkspaceMember(workspaceId)'
    );
    assert.ok(
      salesOrderCreateBudget < 900,
      `salesOrders allow create estimated expression budget ${salesOrderCreateBudget} is too close to Firestore 1,000-expression limit`
    );
  });

  it('validates aiModelConfig on workspace governance and immutable aiAuditLogs collection rules', () => {
    assert.match(rulesText, /'aiModelConfig'/);
    assert.match(rulesText, /function\s+isValidAiAuditLog\s*\(data\)/);
    assert.match(rulesText, /match\s+\/aiAuditLogs\/\{logId\}/);
    assert.match(rulesText, /match\s+\/aiAuditLogs\/\{logId\}[\s\S]*allow\s+update:\s*if\s+false;/);
  });
});



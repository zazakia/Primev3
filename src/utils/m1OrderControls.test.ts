import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { CustomerRecord } from '../types/customer';
import {
  DEFAULT_WORKSPACE_GOVERNANCE,
  InboundEmailArchiveRecord,
  LearnedMappingRule,
  SalesOrder,
} from '../types/salesOrder';
import { CustomerLedgerEntry } from '../types/settlement';
import { evaluateSenderTrust, levenshteinDistance } from './senderSecurity';
import { applyLearnedMappings, extractMappingCorrections } from './mappingLearner';
import {
  canTransitionOrderStatus,
  createAmendedOrderDraft,
  determineApprovalTier,
  validateSalesOrderControls,
} from './orderValidationEngine';

const sampleCustomers: CustomerRecord[] = [
  {
    id: 'cust_sm',
    fullName: 'SM Retail Supermalls Inc.',
    email: 'procurement@sm-retail.com',
    phone: '+63 82 221 1000',
    streetAddress: 'Quimpo Blvd',
    city: 'Davao City',
    stateOrProvince: 'Davao del Sur',
    postalCode: '8000',
    idType: 'BIR 2303',
    idNumber: '000-123-456-000',
    creditLimit: 100000,
    authorizedDomains: ['sm-retail.com', 'sminvestments.com'],
    contractPrices: [
      { sku: 'PCMC-OIL-5L', description: 'Cooking Oil 5L', uom: 'boxes', contractPrice: 1200 },
      { sku: 'PCMC-FLR-25K', description: 'Premium Flour 25kg', uom: 'sacks', contractPrice: 950 },
    ],
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
  },
];

const sampleExistingOrders: SalesOrder[] = [
  {
    id: 'so_1',
    orderNumber: 'SO-PCMC-2026-0001',
    clientPoNumber: 'PO-SM-9001',
    clientName: 'Elena Cruz',
    clientCompany: 'SM Retail Supermalls Inc.',
    clientEmail: 'procurement@sm-retail.com',
    clientPhone: '',
    deliveryAddress: 'SM City Davao Warehouse',
    city: 'Davao City',
    stateOrProvince: 'Davao del Sur',
    orderDate: '2026-03-01',
    paymentTerms: '30 Days Net',
    status: 'approved',
    lineItems: [
      {
        id: 'li_1',
        itemCode: 'PCMC-OIL-5L',
        description: 'Cooking Oil 5L',
        quantity: 20,
        uom: 'boxes',
        unitPrice: 1200,
        lineTotal: 24000,
      },
    ],
    subtotal: 24000,
    vatRate: 0.12,
    taxAmount: 2880,
    discountAmount: 0,
    totalAmount: 26880,
    branchId: 'davao_main',
    encodedBy: 'Encoder Ana',
    encodedByUid: 'uid_encoder_1',
    encodedAt: '2026-03-01T08:00:00Z',
    createdAt: '2026-03-01T08:00:00Z',
    updatedAt: '2026-03-01T08:00:00Z',
  },
  {
    id: 'so_2',
    orderNumber: 'SO-PCMC-2026-0002',
    clientPoNumber: 'PO-SM-9002',
    clientName: 'Elena Cruz',
    clientCompany: 'SM Retail Supermalls Inc.',
    clientEmail: 'procurement@sm-retail.com',
    clientPhone: '',
    deliveryAddress: 'SM City Davao Warehouse',
    city: 'Davao City',
    stateOrProvince: 'Davao del Sur',
    orderDate: '2026-03-05',
    paymentTerms: '30 Days Net',
    status: 'fulfilled',
    lineItems: [
      {
        id: 'li_2',
        itemCode: 'PCMC-OIL-5L',
        description: 'Cooking Oil 5L',
        quantity: 25,
        uom: 'boxes',
        unitPrice: 1200,
        lineTotal: 30000,
      },
    ],
    subtotal: 30000,
    vatRate: 0.12,
    taxAmount: 3600,
    discountAmount: 0,
    totalAmount: 33600,
    branchId: 'davao_main',
    encodedAt: '2026-03-05T08:00:00Z',
    createdAt: '2026-03-05T08:00:00Z',
    updatedAt: '2026-03-05T08:00:00Z',
  },
];

describe('Milestone 1 — Sender Fraud & Look-Alike Verification', () => {
  it('verifies exact registered buyer email and authorized corporate domains', () => {
    const exact = evaluateSenderTrust('procurement@sm-retail.com', 'Elena Cruz', sampleCustomers);
    assert.equal(exact.status, 'verified');
    assert.equal(exact.matchedCustomerId, 'cust_sm');

    const corpSibling = evaluateSenderTrust('buyer2@sminvestments.com', 'Buyer 2', sampleCustomers);
    assert.equal(corpSibling.status, 'verified');
  });

  it('catches homoglyph & typosquatting look-alike domains before AI extraction', () => {
    assert.equal(levenshteinDistance('sm-retail', 'sm-retai1'), 1);

    const homoglyph = evaluateSenderTrust('orders@sm-retai1.com', 'SM Purchasing', sampleCustomers);
    assert.equal(homoglyph.status, 'lookalike_warning');
    assert.equal(homoglyph.suspectedImpersonatedDomain, 'sm-retail.com');

    const typo = evaluateSenderTrust('orders@sm-retaill.com', 'SM Purchasing', sampleCustomers);
    assert.equal(typo.status, 'lookalike_warning');
  });

  it('flags free webmail impersonating a known corporate client and gates unknown senders', () => {
    const webmailImpersonation = evaluateSenderTrust(
      'sm.purchasing.dvo@gmail.com',
      'SM Retail Supermalls Inc.',
      sampleCustomers
    );
    assert.equal(webmailImpersonation.status, 'lookalike_warning');

    const unknown = evaluateSenderTrust('hello@brandnewbuyer.ph', 'New Client', sampleCustomers);
    assert.equal(unknown.status, 'unknown_sender');
  });

  it('respects staff_approved and quarantined statuses from Firestore inbound email archive', () => {
    const archive: InboundEmailArchiveRecord[] = [
      {
        id: 'arch_1',
        gmailMessageId: 'gm_1',
        subject: 'PO',
        fromName: 'Trusted Buyer',
        fromEmail: 'buyer@newclient.ph',
        senderDomain: 'newclient.ph',
        receivedAt: '2026-03-10T00:00:00Z',
        senderTrustStatus: 'staff_approved',
        verifiedBy: 'Manager Carlo',
        extractionStatus: 'extracted',
        createdAt: '2026-03-10T00:00:00Z',
        updatedAt: '2026-03-10T00:00:00Z',
      },
      {
        id: 'arch_2',
        gmailMessageId: 'gm_2',
        subject: 'Urgent PO',
        fromName: 'Fake Buyer',
        fromEmail: 'spoof@sm-retai1.com',
        senderDomain: 'sm-retai1.com',
        receivedAt: '2026-03-10T00:00:00Z',
        senderTrustStatus: 'quarantined',
        extractionStatus: 'quarantined',
        createdAt: '2026-03-10T00:00:00Z',
        updatedAt: '2026-03-10T00:00:00Z',
      },
    ];

    assert.equal(
      evaluateSenderTrust('buyer@newclient.ph', 'Trusted Buyer', sampleCustomers, archive).status,
      'staff_approved'
    );
    assert.equal(
      evaluateSenderTrust('spoof@sm-retai1.com', 'Fake Buyer', sampleCustomers, archive).status,
      'quarantined'
    );
  });
});

describe('Milestone 1 — SKU, UOM, and Ship-To Mapping Learner', () => {
  it('extracts staff corrections from Split-Screen review and auto-applies them on future POs', () => {
    const rawSuggested: Partial<SalesOrder> = {
      clientCompany: 'SM Retail Supermalls Inc.',
      deliveryAddress: 'SM Lanang Rear Dock',
      lineItems: [
        {
          id: 'li_raw_1',
          itemCode: 'SM-COOKOIL-5L',
          description: 'Cooking Oil 5L',
          quantity: 10,
          uom: 'cases',
          unitPrice: 1200,
          lineTotal: 12000,
        },
      ],
    };

    const editedOrder: SalesOrder = {
      ...sampleExistingOrders[0],
      id: 'so_new_1',
      deliveryAddress: 'SM Lanang Premier Receiving Bay 3, JP Laurel Ave',
      lineItems: [
        {
          id: 'li_raw_1',
          itemCode: 'PCMC-OIL-5L',
          description: 'Prime Choice Cooking Oil 5L',
          quantity: 10,
          uom: 'boxes',
          unitPrice: 1200,
          lineTotal: 12000,
        },
      ],
    };

    const learned: LearnedMappingRule[] = extractMappingCorrections(
      rawSuggested,
      editedOrder,
      [],
      'Encoder Ana'
    );

    assert.equal(learned.length, 3);
    assert.ok(learned.some((r) => r.ruleType === 'ship_to' && r.targetValue.includes('Bay 3')));
    assert.ok(learned.some((r) => r.ruleType === 'sku' && r.targetValue === 'PCMC-OIL-5L'));
    assert.ok(learned.some((r) => r.ruleType === 'uom' && r.targetValue === 'boxes'));

    // Now test auto-application on a future PO from the same client
    const applied = applyLearnedMappings(rawSuggested, learned);
    assert.equal(applied.appliedRuleIds.length, 3);
    assert.equal(
      applied.mappedOrder.deliveryAddress,
      'SM Lanang Premier Receiving Bay 3, JP Laurel Ave'
    );
    assert.equal(applied.mappedOrder.lineItems?.[0].itemCode, 'PCMC-OIL-5L');
    assert.equal(applied.mappedOrder.lineItems?.[0].uom, 'boxes');
  });
});

describe('Milestone 1 — Order Validation Controls, Approval Matrix & Versioning', () => {
  it('flags Duplicate PO, Price-Off-Contract, Credit Limit Exceeded, Unusual Order, and Low Confidence', () => {
    const ledger: CustomerLedgerEntry[] = [
      {
        id: 'led_1',
        customerName: 'Elena Cruz',
        companyName: 'SM Retail Supermalls Inc.',
        branchId: 'davao_main',
        date: '2026-03-08',
        referenceNumber: 'INV-1001',
        entryType: 'invoice',
        debit: 40000,
        credit: 0,
        balance: 40000,
        description: 'Open AR invoice',
      },
    ];

    // Existing open order (so_1 = 26,880) + Ledger open balance (40,000) + Candidate (95,000) = 161,880 > 100,000 credit limit!
    const result = validateSalesOrderControls(
      {
        id: 'so_candidate',
        clientPoNumber: 'PO-SM-9001', // Duplicate of so_1
        clientCompany: 'SM Retail Supermalls Inc.',
        clientName: 'Elena Cruz',
        clientEmail: 'procurement@sm-retail.com',
        lineItems: [
          {
            id: 'li_c1',
            itemCode: 'PCMC-OIL-5L',
            description: 'Cooking Oil 5L',
            quantity: 100,
            uom: 'boxes',
            unitPrice: 950, // 20.8% below contract price 1200!
            lineTotal: 95000,
          },
        ],
        totalAmount: 95000, // > 2.5x avg (~30,240)
      },
      sampleExistingOrders,
      sampleCustomers,
      ledger,
      DEFAULT_WORKSPACE_GOVERNANCE,
      { poNumber: 96, deliveryAddress: 70 }
    );

    const flagTypes = new Set(result.flags.map((f) => f.type));
    assert.ok(flagTypes.has('duplicate_po'));
    assert.ok(flagTypes.has('price_off_contract'));
    assert.ok(flagTypes.has('credit_limit_exceeded'));
    assert.ok(flagTypes.has('unusual_order'));
    assert.ok(flagTypes.has('low_confidence_fields'));
    assert.equal(result.requiresCreditHold, true);
    assert.equal(result.approvalRequiredTier, 'manager');
    assert.equal(determineApprovalTier(125000, DEFAULT_WORKSPACE_GOVERNANCE), 'executive');
  });

  it('enforces Separation of Duties (no self-approval), credit-hold release role, and approval matrix thresholds', () => {
    const orderPending: SalesOrder = {
      ...sampleExistingOrders[0],
      status: 'encoded',
      totalAmount: 65000, // Manager tier (>= 50k)
      approvalRequiredTier: 'manager',
      encodedByUid: 'uid_staff_a',
    };

    // Encoder cannot approve
    assert.equal(
      canTransitionOrderStatus({
        order: orderPending,
        nextStatus: 'approved',
        userRole: 'encoder',
        actorUid: 'uid_staff_b',
      }).allowed,
      false
    );

    // No self-approval even if Manager encoded it
    assert.equal(
      canTransitionOrderStatus({
        order: orderPending,
        nextStatus: 'approved',
        userRole: 'manager',
        actorUid: 'uid_staff_a',
      }).allowed,
      false
    );

    // Different Manager can approve ₱65k order
    assert.equal(
      canTransitionOrderStatus({
        order: orderPending,
        nextStatus: 'approved',
        userRole: 'manager',
        actorUid: 'uid_manager_2',
      }).allowed,
      true
    );

    // Order >= ₱100k requires Executive/Admin
    const execOrder: SalesOrder = {
      ...orderPending,
      totalAmount: 150000,
      approvalRequiredTier: 'executive',
    };
    assert.equal(
      canTransitionOrderStatus({
        order: execOrder,
        nextStatus: 'approved',
        userRole: 'manager',
        actorUid: 'uid_manager_2',
      }).allowed,
      false
    );
    assert.equal(
      canTransitionOrderStatus({
        order: execOrder,
        nextStatus: 'approved',
        userRole: 'executive',
        actorUid: 'uid_exec_1',
      }).allowed,
      true
    );

    // Credit hold release blocked for Accountant, allowed for Manager
    const holdOrder: SalesOrder = {
      ...orderPending,
      status: 'on_credit_hold',
    };
    assert.equal(
      canTransitionOrderStatus({
        order: holdOrder,
        nextStatus: 'approved',
        userRole: 'accountant',
        actorUid: 'uid_acct_1',
      }).allowed,
      false
    );
    assert.equal(
      canTransitionOrderStatus({
        order: holdOrder,
        nextStatus: 'approved',
        userRole: 'manager',
        actorUid: 'uid_manager_2',
      }).allowed,
      true
    );
  });

  it('creates versioned PO Amendment draft resetting approval and queueing NOAH re-sync', () => {
    const keyedOrder: SalesOrder = {
      ...sampleExistingOrders[0],
      status: 'keyed_confirmed',
      version: 1,
      legacyDocumentNumber: 'NOAH-SO-2026-4410',
    };

    const amended = createAmendedOrderDraft(
      keyedOrder,
      'Client added 10 boxes Cooking Oil',
      'Encoder Ana',
      'uid_encoder_1',
      'davao_main'
    );

    assert.equal(amended.version, 2);
    assert.equal(amended.amendedFromOrderId, keyedOrder.id);
    assert.equal(amended.status, 'pending_review');
    assert.equal(amended.orderNumber, 'SO-PCMC-2026-0001-R2');
    assert.equal(amended.legacySyncStatus, 'queued');
    assert.equal(amended.legacyDocumentNumber, undefined);
    assert.ok((amended.statusHistory?.length || 0) >= 1);
  });
});

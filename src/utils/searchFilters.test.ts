import test from 'node:test';
import assert from 'node:assert';
import { CustomerRecord } from '../types/customer';
import { BankCheckRecord } from '../types/check';
import { SalesOrder } from '../types/salesOrder';

test('Customer search filters by name, company, and transaction/ID number', () => {
  const sampleCustomers: CustomerRecord[] = [
    {
      id: 'cust-1',
      fullName: 'Sophia Isabelle Chen',
      email: 'sophia.chen@pacificdistributors.ph',
      phone: '+63 917 555 0192',
      idType: 'Driver License',
      idNumber: 'CA-D8820491',
      dateOfBirth: '1988-04-12',
      streetAddress: 'Unit 1204, Tower 1, High Street South',
      city: 'Taguig City',
      stateOrProvince: 'Metro Manila',
      postalCode: '1634',
      documentSummary: 'Pacific Distributors Ph Corp account contact',
      notes: 'Key buyer for Pacific Distributors',
      createdAt: '2026-02-15T08:30:00Z',
      updatedAt: '2026-02-15T08:30:00Z',
    },
    {
      id: 'cust-2',
      fullName: 'Metro Retail Stores Group Inc',
      email: 'purchasing@mrsgi.com.ph',
      phone: '+63 32 230 8888',
      idType: 'TIN / Corporate ID',
      idNumber: '000-112-456-000',
      dateOfBirth: '2003-09-15',
      streetAddress: 'V. Rama Ave cor. M. Velez St.',
      city: 'Cebu City',
      stateOrProvince: 'Cebu',
      postalCode: '6000',
      documentSummary: 'Direct Wholesale corporate account',
      notes: 'Procurement Officer: Eduardo Ramos',
      createdAt: '2026-03-01T10:00:00Z',
      updatedAt: '2026-03-01T10:00:00Z',
    },
  ];

  const filterCustomers = (query: string) => {
    const q = query.toLowerCase().trim();
    return sampleCustomers.filter((c) => {
      return (
        !q ||
        c.fullName.toLowerCase().includes(q) ||
        c.email.toLowerCase().includes(q) ||
        c.phone.toLowerCase().includes(q) ||
        c.idNumber.toLowerCase().includes(q) ||
        (c.idType && c.idType.toLowerCase().includes(q)) ||
        c.city.toLowerCase().includes(q) ||
        c.streetAddress.toLowerCase().includes(q) ||
        (c.notes && c.notes.toLowerCase().includes(q)) ||
        (c.documentSummary && c.documentSummary.toLowerCase().includes(q))
      );
    });
  };

  // Filter by name
  assert.strictEqual(filterCustomers('sophia').length, 1);
  assert.strictEqual(filterCustomers('sophia')[0].id, 'cust-1');

  // Filter by company in fullName or notes
  assert.strictEqual(filterCustomers('Metro Retail').length, 1);
  assert.strictEqual(filterCustomers('Pacific Distributors').length, 1);

  // Filter by transaction / ID number
  assert.strictEqual(filterCustomers('CA-D8820491').length, 1);
  assert.strictEqual(filterCustomers('112-456').length, 1);

  // Whitespace & case handling
  assert.strictEqual(filterCustomers('   000-112   ').length, 1);

  // Empty query returns all
  assert.strictEqual(filterCustomers('').length, 2);
});

test('Bank Check search filters by drawer, company, payee, check #, account #, and bank', () => {
  const sampleChecks: BankCheckRecord[] = [
    {
      id: 'chk-1',
      checkNumber: '0004928104',
      accountNumber: '007-3-00482-1',
      bankName: 'Metropolitan Bank & Trust Co.',
      branch: 'BGC Uptown Branch',
      payee: 'Prime Choice Marketing Corporation',
      amount: 145000,
      amountInWords: 'ONE HUNDRED FORTY FIVE THOUSAND PESOS ONLY',
      checkDate: '2026-03-25',
      issuerName: 'Pacific Apex Distribution Corp',
      status: 'undeposited',
      remarks: 'Payment for SO-PCMC-2026-0101',
      createdAt: '2026-03-20T10:00:00Z',
      updatedAt: '2026-03-20T10:00:00Z',
    },
    {
      id: 'chk-2',
      checkNumber: '8820194821',
      accountNumber: '118-2-90184-5',
      bankName: 'BDO Unibank, Inc.',
      branch: 'Ortigas Center Branch',
      payee: 'Prime Choice Marketing Corporation',
      amount: 87500,
      amountInWords: 'EIGHTY SEVEN THOUSAND FIVE HUNDRED PESOS ONLY',
      checkDate: '2026-03-28',
      issuerName: 'Gold Standard Fitness Gym Inc',
      status: 'cleared',
      remarks: 'Quarterly protein consignment settlement',
      createdAt: '2026-03-21T11:00:00Z',
      updatedAt: '2026-03-21T11:00:00Z',
    },
  ];

  const filterChecks = (query: string) => {
    const q = query.toLowerCase().trim();
    return sampleChecks.filter((c) => {
      return (
        !q ||
        c.checkNumber.toLowerCase().includes(q) ||
        (c.accountNumber && c.accountNumber.toLowerCase().includes(q)) ||
        c.payee.toLowerCase().includes(q) ||
        c.issuerName.toLowerCase().includes(q) ||
        c.bankName.toLowerCase().includes(q) ||
        c.branch.toLowerCase().includes(q) ||
        (c.remarks && c.remarks.toLowerCase().includes(q)) ||
        (c.amountInWords && c.amountInWords.toLowerCase().includes(q)) ||
        c.amount.toString().includes(q) ||
        c.checkDate.includes(q)
      );
    });
  };

  // Filter by check number (transaction number)
  assert.strictEqual(filterChecks('0004928104').length, 1);
  assert.strictEqual(filterChecks('0004928104')[0].id, 'chk-1');

  // Filter by account number
  assert.strictEqual(filterChecks('007-3').length, 1);
  assert.strictEqual(filterChecks('118-2-90184-5').length, 1);

  // Filter by issuer / company name
  assert.strictEqual(filterChecks('Pacific Apex').length, 1);
  assert.strictEqual(filterChecks('Gold Standard').length, 1);

  // Filter by bank
  assert.strictEqual(filterChecks('Metropolitan').length, 1);
  assert.strictEqual(filterChecks('BDO').length, 1);

  // Empty returns all
  assert.strictEqual(filterChecks('').length, 2);
});

test('Sales Order search filters by client name, company, SO #, PO #, SKU line items', () => {
  const sampleOrders: SalesOrder[] = [
    {
      id: 'so-1',
      orderNumber: 'SO-PCMC-2026-0101',
      clientPoNumber: 'PO-APEX-2026-0811',
      orderDate: '2026-03-20',
      clientCompany: 'Pacific Apex Distribution Corp',
      clientName: 'Alexander Vance',
      clientEmail: 'procurement@pacificapex.ph',
      clientPhone: '+63 917 555 4410',
      deliveryAddress: 'Block 4 Lot 2 Laguna Technopark',
      city: 'Santa Rosa',
      stateOrProvince: 'Laguna',
      status: 'encoded',
      paymentTerms: '30 Days Net',
      lineItems: [
        {
          id: 'li-1',
          itemCode: 'PCMC-WHEY-2KG',
          description: 'Prime Choice 100% Pure Whey Isolate 2kg Chocolate',
          quantity: 20,
          uom: 'boxes',
          unitPrice: 3200,
          lineTotal: 64000,
        },
      ],
      subtotal: 64000,
      vatRate: 0.12,
      taxAmount: 7680,
      discountAmount: 0,
      totalAmount: 71680,
      notes: 'Deliver to Warehouse 2',
      encodedAt: '2026-03-20T08:00:00Z',
      createdAt: '2026-03-20T08:00:00Z',
      updatedAt: '2026-03-20T08:00:00Z',
    },
    {
      id: 'so-2',
      orderNumber: 'SO-PCMC-2026-0102',
      clientPoNumber: 'PO-RRH-2026-9901',
      orderDate: '2026-03-21',
      clientCompany: 'Robinsons Supermarket Corporation',
      clientName: 'Carmen Santos',
      clientEmail: 'carmen.santos@robinsons.com.ph',
      clientPhone: '+63 2 8395 3888',
      deliveryAddress: 'Robinsons Logistics Center',
      city: 'Pasig City',
      stateOrProvince: 'Metro Manila',
      status: 'pending_review',
      paymentTerms: 'Check Upon Delivery (Metrobank)',
      lineItems: [
        {
          id: 'li-2',
          itemCode: 'PCMC-CREA-500G',
          description: 'Prime Choice Micronized Creatine Monohydrate 500g',
          quantity: 50,
          uom: 'pcs',
          unitPrice: 850,
          lineTotal: 42500,
        },
      ],
      subtotal: 42500,
      vatRate: 0.12,
      taxAmount: 5100,
      discountAmount: 0,
      totalAmount: 47600,
      notes: 'Scheduled for morning delivery batch',
      encodedAt: '2026-03-21T09:00:00Z',
      createdAt: '2026-03-21T09:00:00Z',
      updatedAt: '2026-03-21T09:00:00Z',
    },
  ];

  const filterOrders = (query: string) => {
    const q = query.toLowerCase().trim();
    return sampleOrders.filter((order) => {
      return (
        !q ||
        order.orderNumber.toLowerCase().includes(q) ||
        (order.clientPoNumber && order.clientPoNumber.toLowerCase().includes(q)) ||
        order.clientCompany.toLowerCase().includes(q) ||
        order.clientName.toLowerCase().includes(q) ||
        order.clientEmail.toLowerCase().includes(q) ||
        (order.clientPhone && order.clientPhone.toLowerCase().includes(q)) ||
        (order.paymentTerms && order.paymentTerms.toLowerCase().includes(q)) ||
        (order.deliveryAddress && order.deliveryAddress.toLowerCase().includes(q)) ||
        (order.city && order.city.toLowerCase().includes(q)) ||
        (order.notes && order.notes.toLowerCase().includes(q)) ||
        order.totalAmount.toString().includes(q) ||
        order.lineItems.some((item) =>
          item.itemCode.toLowerCase().includes(q) || item.description.toLowerCase().includes(q)
        )
      );
    });
  };

  // Filter by company
  assert.strictEqual(filterOrders('Robinsons').length, 1);
  assert.strictEqual(filterOrders('Pacific Apex').length, 1);

  // Filter by client contact name
  assert.strictEqual(filterOrders('Carmen Santos').length, 1);
  assert.strictEqual(filterOrders('Alexander Vance').length, 1);

  // Filter by transaction order number (SO#)
  assert.strictEqual(filterOrders('SO-PCMC-2026-0101').length, 1);
  assert.strictEqual(filterOrders('0102').length, 1);

  // Filter by client PO number
  assert.strictEqual(filterOrders('PO-RRH-2026-9901').length, 1);
  assert.strictEqual(filterOrders('PO-APEX').length, 1);

  // Filter by SKU item code or item description
  assert.strictEqual(filterOrders('PCMC-CREA-500G').length, 1);
  assert.strictEqual(filterOrders('Whey Isolate').length, 1);

  // Empty query returns all
  assert.strictEqual(filterOrders('').length, 2);
});

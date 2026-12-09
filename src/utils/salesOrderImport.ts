/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { SalesOrder, OrderLineItem, SalesOrderStatus } from '../types/salesOrder';
import { calculateOrderTotals, generateOrderNumber } from './salesOrderStorage';

export interface ValidationError {
  field: string;
  message: string;
  severity: 'error' | 'warning';
}

export interface ValidatedSalesOrderImport {
  tempId: string;
  order: SalesOrder;
  isValid: boolean;
  errors: string[];
  warnings: string[];
  sourceRows: number[];
}

export interface ParsedBatchImportResult {
  orders: ValidatedSalesOrderImport[];
  totalRowsProcessed: number;
  validOrdersCount: number;
  invalidOrdersCount: number;
  totalBatchAmount: number;
  detectedHeaders: string[];
}

/**
 * Standard RFC 4180 compliant CSV / TSV parser.
 * Correctly parses commas, double-quoted fields, escaped quotes, and newlines.
 */
export function parseCsvRows(content: string): string[][] {
  const rows: string[][] = [];
  let currentRow: string[] = [];
  let currentField = '';
  let insideQuotes = false;
  let i = 0;

  // Determine delimiter: detect if tab-separated or comma-separated
  const firstLine = content.split(/\r\n|\n|\r/)[0] || '';
  const delimiter = firstLine.includes('\t') && !firstLine.includes(',') ? '\t' : ',';

  while (i < content.length) {
    const char = content[i];
    const nextChar = content[i + 1];

    if (insideQuotes) {
      if (char === '"') {
        if (nextChar === '"') {
          // Escaped quote: "" -> "
          currentField += '"';
          i += 2;
          continue;
        } else {
          // End of quoted field
          insideQuotes = false;
          i++;
          continue;
        }
      } else {
        currentField += char;
        i++;
        continue;
      }
    } else {
      if (char === '"') {
        insideQuotes = true;
        i++;
        continue;
      } else if (char === delimiter) {
        currentRow.push(currentField.trim());
        currentField = '';
        i++;
        continue;
      } else if (char === '\r') {
        if (nextChar === '\n') {
          i += 2;
        } else {
          i++;
        }
        currentRow.push(currentField.trim());
        if (currentRow.some((f) => f.length > 0)) {
          rows.push(currentRow);
        }
        currentRow = [];
        currentField = '';
        continue;
      } else if (char === '\n') {
        currentRow.push(currentField.trim());
        if (currentRow.some((f) => f.length > 0)) {
          rows.push(currentRow);
        }
        currentRow = [];
        currentField = '';
        i++;
        continue;
      } else {
        currentField += char;
        i++;
        continue;
      }
    }
  }

  // Push final trailing field and row
  if (currentField.length > 0 || currentRow.length > 0) {
    currentRow.push(currentField.trim());
    if (currentRow.some((f) => f.length > 0)) {
      rows.push(currentRow);
    }
  }

  return rows;
}

/**
 * Validates required client data and order line items.
 */
export function validateSalesOrderData(order: Partial<SalesOrder>): {
  isValid: boolean;
  errors: string[];
  warnings: string[];
} {
  const errors: string[] = [];
  const warnings: string[] = [];

  // 1. Client Company / Account Name (Strictly Required)
  if (!order.clientCompany || order.clientCompany.trim().length < 2) {
    errors.push('Client Company / Enterprise Name is required (minimum 2 characters).');
  }

  // 2. Client Contact Name
  if (!order.clientName || order.clientName.trim().length < 2) {
    warnings.push('Contact person name is missing; company name will be used.');
  }

  // 3. Client Email Validation (Strictly Required)
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  if (!order.clientEmail || !order.clientEmail.trim()) {
    errors.push('Client email address is required for order intake & confirmation.');
  } else if (!emailRegex.test(order.clientEmail.trim())) {
    errors.push(`Invalid email address format: "${order.clientEmail}".`);
  }

  // 4. Delivery Address & City
  if (!order.deliveryAddress || order.deliveryAddress.trim().length < 3) {
    errors.push('Delivery destination address is required for dispatch.');
  }

  // 5. Order Date
  if (!order.orderDate || isNaN(Date.parse(order.orderDate))) {
    errors.push('Valid Order Date (YYYY-MM-DD) is required.');
  }

  // 6. Line Items Validation
  if (!order.lineItems || order.lineItems.length === 0) {
    errors.push('Order must contain at least 1 line item.');
  } else {
    order.lineItems.forEach((item, idx) => {
      const itemNum = idx + 1;
      if (!item.itemCode || !item.itemCode.trim()) {
        errors.push(`Line Item #${itemNum}: Item SKU / Code is required.`);
      }
      if (!item.description || !item.description.trim()) {
        errors.push(`Line Item #${itemNum}: Product description is required.`);
      }
      if (typeof item.quantity !== 'number' || isNaN(item.quantity) || item.quantity <= 0) {
        errors.push(`Line Item #${itemNum} (${item.itemCode || 'SKU'}): Quantity must be greater than 0.`);
      }
      if (typeof item.unitPrice !== 'number' || isNaN(item.unitPrice) || item.unitPrice < 0) {
        errors.push(`Line Item #${itemNum} (${item.itemCode || 'SKU'}): Unit price cannot be negative.`);
      }
    });
  }

  // 7. Payment Terms Warning
  if (!order.paymentTerms || !order.paymentTerms.trim()) {
    warnings.push('No payment terms specified; defaulting to "Check Upon Delivery (Metrobank)".');
  }

  return {
    isValid: errors.length === 0,
    errors,
    warnings,
  };
}

/**
 * Normalizes header string to find matching column indexes.
 */
function findColIndex(headers: string[], ...aliases: string[]): number {
  const normalized = headers.map((h) => h.toLowerCase().replace(/[^a-z0-9]/g, ''));
  // First pass: exact matches
  for (const alias of aliases) {
    const normAlias = alias.toLowerCase().replace(/[^a-z0-9]/g, '');
    const idx = normalized.findIndex((h) => h === normAlias);
    if (idx !== -1) return idx;
  }
  // Second pass: substantive contains matches (min 4 chars to prevent substring false positives)
  for (const alias of aliases) {
    const normAlias = alias.toLowerCase().replace(/[^a-z0-9]/g, '');
    if (normAlias.length >= 4) {
      const idx = normalized.findIndex((h) => h.includes(normAlias));
      if (idx !== -1) return idx;
    }
  }
  return -1;
}

/**
 * Parses raw CSV content into grouped, validated Sales Orders.
 * Supports multi-line orders grouped by Client PO# or Order#.
 */
export function processBatchCsv(csvText: string): ParsedBatchImportResult {
  const rows = parseCsvRows(csvText);

  if (rows.length < 2) {
    return {
      orders: [],
      totalRowsProcessed: 0,
      validOrdersCount: 0,
      invalidOrdersCount: 0,
      totalBatchAmount: 0,
      detectedHeaders: [],
    };
  }

  const rawHeaders = rows[0];
  const dataRows = rows.slice(1);

  // Map header columns with aliases
  const colPo = findColIndex(rawHeaders, 'ponumber', 'clientponumber', 'pono', 'purchaseorder', 'orderref', 'po');
  const colOrderNo = findColIndex(rawHeaders, 'ordernumber', 'salesordernumber', 'sono', 'salesorderno', 'salesorder');
  const colCompany = findColIndex(rawHeaders, 'clientcompany', 'company', 'client', 'customer', 'customername', 'companyname', 'clientname');
  const colContact = findColIndex(rawHeaders, 'contactname', 'clientname', 'contactperson', 'attn', 'contact');
  const colEmail = findColIndex(rawHeaders, 'email', 'clientemail', 'contactemail', 'accountemail');
  const colPhone = findColIndex(rawHeaders, 'phone', 'clientphone', 'phonenumber', 'tel', 'mobile');
  const colAddress = findColIndex(rawHeaders, 'deliveryaddress', 'address', 'shipto', 'destination', 'streetaddress');
  const colCity = findColIndex(rawHeaders, 'city', 'municipality');
  const colProvince = findColIndex(rawHeaders, 'province', 'state', 'stateorprovince', 'region');
  const colPostal = findColIndex(rawHeaders, 'postalcode', 'zip', 'zipcode');
  const colOrderDate = findColIndex(rawHeaders, 'orderdate', 'date', 'dated');
  const colDeliveryDate = findColIndex(rawHeaders, 'requesteddeliverydate', 'deliverydate', 'targetdelivery', 'duedate');
  const colPaymentTerms = findColIndex(rawHeaders, 'paymentterms', 'terms', 'payment');
  const colNotes = findColIndex(rawHeaders, 'notes', 'remarks', 'specialinstructions', 'comments');

  // Item columns
  const colItemCode = findColIndex(rawHeaders, 'itemcode', 'sku', 'productcode', 'code', 'item#', 'itemno');
  const colItemDesc = findColIndex(rawHeaders, 'description', 'itemdescription', 'itemname', 'product', 'productdescription', 'item');
  const colQty = findColIndex(rawHeaders, 'quantity', 'qty', 'count', 'pieces');
  const colUom = findColIndex(rawHeaders, 'uom', 'unit', 'unitofmeasure');
  const colUnitPrice = findColIndex(rawHeaders, 'unitprice', 'price', 'rate', 'cost', 'unitcost');

  // Group rows by Order Identifier (PO#, Order#, or Company+Date)
  interface OrderGroup {
    key: string;
    clientCompany: string;
    clientName: string;
    clientEmail: string;
    clientPhone: string;
    clientPoNumber: string;
    orderNumber: string;
    deliveryAddress: string;
    city: string;
    stateOrProvince: string;
    postalCode: string;
    orderDate: string;
    requestedDeliveryDate: string;
    paymentTerms: string;
    notes: string;
    lineItems: OrderLineItem[];
    sourceRows: number[];
  }

  const groups = new Map<string, OrderGroup>();

  dataRows.forEach((row, rowIndex) => {
    // Skip empty lines
    if (!row.some((cell) => cell.length > 0)) return;

    const rowNumber = rowIndex + 2; // 1-indexed, accounting for header

    const poVal = colPo !== -1 ? row[colPo] || '' : '';
    const companyVal = colCompany !== -1 ? row[colCompany] || '' : '';
    const emailVal = colEmail !== -1 ? row[colEmail] || '' : '';
    const orderNoVal = colOrderNo !== -1 ? row[colOrderNo] || '' : '';
    const dateVal = colOrderDate !== -1 ? row[colOrderDate] || '' : new Date().toISOString().slice(0, 10);

    // Grouping key: Prefer PO number if available, else Order#, else Company+Date
    const groupKey = (poVal && poVal.trim().length > 0)
      ? `PO_${poVal.trim().toUpperCase()}`
      : (orderNoVal && orderNoVal.trim().length > 0)
      ? `SO_${orderNoVal.trim().toUpperCase()}`
      : `COMP_${companyVal.trim().toLowerCase()}_${dateVal}`;

    let group = groups.get(groupKey);
    if (!group) {
      group = {
        key: groupKey,
        clientCompany: companyVal,
        clientName: colContact !== -1 ? row[colContact] || companyVal : companyVal,
        clientEmail: emailVal,
        clientPhone: colPhone !== -1 ? row[colPhone] || '+63 (2) 8000-0000' : '+63 (2) 8000-0000',
        clientPoNumber: poVal,
        orderNumber: orderNoVal,
        deliveryAddress: colAddress !== -1 ? row[colAddress] || '' : '',
        city: colCity !== -1 ? row[colCity] || 'Metro Manila' : 'Metro Manila',
        stateOrProvince: colProvince !== -1 ? row[colProvince] || 'NCR' : 'NCR',
        postalCode: colPostal !== -1 ? row[colPostal] || '1000' : '1000',
        orderDate: dateVal || new Date().toISOString().slice(0, 10),
        requestedDeliveryDate: colDeliveryDate !== -1 ? row[colDeliveryDate] || '' : '',
        paymentTerms: colPaymentTerms !== -1 ? row[colPaymentTerms] || 'Check Upon Delivery (Metrobank)' : 'Check Upon Delivery (Metrobank)',
        notes: colNotes !== -1 ? row[colNotes] || 'Batch imported from CSV' : 'Batch imported from CSV',
        lineItems: [],
        sourceRows: [],
      };
      groups.set(groupKey, group);
    }

    group.sourceRows.push(rowNumber);

    // Fill missing top-level order details if previously blank
    if (!group.clientCompany && companyVal) group.clientCompany = companyVal;
    if (!group.clientEmail && emailVal) group.clientEmail = emailVal;
    if (!group.deliveryAddress && colAddress !== -1 && row[colAddress]) group.deliveryAddress = row[colAddress];

    // Parse Line Item from this row
    const rawSku = colItemCode !== -1 ? row[colItemCode] || '' : '';
    const rawDesc = colItemDesc !== -1 ? row[colItemDesc] || '' : '';
    const rawQtyStr = colQty !== -1 ? row[colQty] || '1' : '1';
    const rawUom = colUom !== -1 ? row[colUom] || 'pcs' : 'pcs';
    const rawPriceStr = colUnitPrice !== -1 ? row[colUnitPrice] || '0' : '0';

    const cleanQty = parseFloat(rawQtyStr.replace(/[^0-9.-]/g, '')) || 0;
    const cleanPrice = parseFloat(rawPriceStr.replace(/[^0-9.-]/g, '')) || 0;

    // Only add item if at least SKU, Desc, or positive qty is present
    if (rawSku || rawDesc || cleanQty > 0 || cleanPrice > 0) {
      group.lineItems.push({
        id: `item_batch_${groupKey}_${group.lineItems.length + 1}_${Date.now()}`,
        itemCode: rawSku || `PCMC-ITM-${String(group.lineItems.length + 1).padStart(3, '0')}`,
        description: rawDesc || 'Commercial Merchandise / Collateral Item',
        quantity: cleanQty,
        uom: rawUom || 'pcs',
        unitPrice: cleanPrice,
        lineTotal: Math.round(cleanQty * cleanPrice * 100) / 100,
      });
    }
  });

  // Convert each grouped record into a ValidatedSalesOrderImport
  const validatedOrders: ValidatedSalesOrderImport[] = [];
  let validCount = 0;
  let invalidCount = 0;
  let totalBatchAmount = 0;

  let orderIndex = 1;
  for (const group of groups.values()) {
    const totals = calculateOrderTotals(group.lineItems, 0, 0.12);

    const generatedOrderNumber = group.orderNumber || generateOrderNumber(orderIndex);

    const orderRecord: SalesOrder = {
      id: `so_batch_${Date.now()}_${orderIndex}`,
      orderNumber: generatedOrderNumber,
      clientPoNumber: group.clientPoNumber || `PO-IMPORT-${String(orderIndex).padStart(4, '0')}`,
      clientName: group.clientName || group.clientCompany,
      clientCompany: group.clientCompany,
      clientEmail: group.clientEmail,
      clientPhone: group.clientPhone,
      deliveryAddress: group.deliveryAddress || 'Metro Manila, Philippines',
      city: group.city || 'Metro Manila',
      stateOrProvince: group.stateOrProvince || 'NCR',
      postalCode: group.postalCode || '1000',
      orderDate: group.orderDate,
      requestedDeliveryDate: group.requestedDeliveryDate || undefined,
      paymentTerms: group.paymentTerms || 'Check Upon Delivery (Metrobank)',
      status: 'encoded' as SalesOrderStatus,
      lineItems: group.lineItems,
      subtotal: totals.subtotal,
      vatRate: 0.12,
      taxAmount: totals.taxAmount,
      discountAmount: totals.discountAmount,
      totalAmount: totals.totalAmount,
      notes: group.notes,
      encodedAt: new Date().toISOString(),
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    const validation = validateSalesOrderData(orderRecord);

    if (validation.isValid) {
      validCount++;
      totalBatchAmount += orderRecord.totalAmount;
    } else {
      invalidCount++;
    }

    validatedOrders.push({
      tempId: `import_item_${orderIndex}_${Date.now()}`,
      order: orderRecord,
      isValid: validation.isValid,
      errors: validation.errors,
      warnings: validation.warnings,
      sourceRows: group.sourceRows,
    });

    orderIndex++;
  }

  return {
    orders: validatedOrders,
    totalRowsProcessed: dataRows.length,
    validOrdersCount: validCount,
    invalidOrdersCount: invalidCount,
    totalBatchAmount: Math.round(totalBatchAmount * 100) / 100,
    detectedHeaders: rawHeaders,
  };
}

/**
 * Returns a ready-to-use sample CSV template string for bulk Sales Order upload.
 */
export function generateSampleSalesOrderCsvTemplate(): string {
  const headers = [
    'PO Number',
    'Client Company',
    'Contact Person',
    'Email',
    'Phone',
    'Delivery Address',
    'City',
    'Province',
    'Order Date',
    'Requested Delivery',
    'Item Code',
    'Item Description',
    'Quantity',
    'UOM',
    'Unit Price (PHP)',
    'Payment Terms',
    'Notes',
  ];

  const sampleRows = [
    [
      'PO-SM-2026-9041',
      'SM Supermalls Group',
      'Patricia Reyes',
      'p.reyes@smsupermalls.com.ph',
      '+63 (2) 8876-1111',
      'SM Southmall Logistics Receiving Dock, Alabang-Zapote Road',
      'Las Piñas City',
      'Metro Manila',
      '2026-11-09',
      '2026-11-18',
      'PCMC-DSP-502',
      'Premium Illuminated Acrylic Retail Display Showcases (60x120cm)',
      '15',
      'sets',
      '4800.00',
      'Check Upon Delivery (Metrobank)',
      'Gate pass required for Las Pinas receiving dock',
    ],
    [
      'PO-SM-2026-9041',
      'SM Supermalls Group',
      'Patricia Reyes',
      'p.reyes@smsupermalls.com.ph',
      '+63 (2) 8876-1111',
      'SM Southmall Logistics Receiving Dock, Alabang-Zapote Road',
      'Las Piñas City',
      'Metro Manila',
      '2026-11-09',
      '2026-11-18',
      'PCMC-MKT-310',
      'Heavy-Duty Double-Sided Fabric Pop-Up Banners with Wheeled Trolley',
      '12',
      'pcs',
      '3250.00',
      'Check Upon Delivery (Metrobank)',
      'Include mounting screws and trolley bag',
    ],
    [
      'PO-PG-88204',
      'Puregold Price Club, Inc.',
      'Danilo Cruz',
      'danilo.cruz@puregold.com.ph',
      '+63 (917) 555-8833',
      'Puregold Central Distribution Facility, Tabang',
      'Guiguinto',
      'Bulacan',
      '2026-11-09',
      '2026-11-22',
      'PCMC-STD-104',
      'Heavy-Duty PVC Free-Standing Display Standees (180cm H)',
      '40',
      'units',
      '2400.00',
      '30 Days Net',
      'Central warehouse consolidated pallet delivery',
    ],
    [
      'PO-MW-99120',
      'Megaworld Lifestyle Malls (Commercial Operations)',
      'Marielle Santos',
      'm.santos@megaworldcorp.com',
      '+63 (2) 8894-6300',
      'Megaworld Operations Depot, 36th Street corner 9th Avenue, BGC',
      'Taguig City',
      'Metro Manila',
      '2026-11-08',
      '2026-11-25',
      'PCMC-KIO-701',
      'Freestanding Wayfinding & Retail Directory Sign Kiosks',
      '6',
      'units',
      '14500.00',
      'Check Upon Delivery (Metrobank)',
      'Uptown Mall night ingress delivery authorization',
    ],
  ];

  const escapeCell = (val: string) => {
    if (val.includes(',') || val.includes('"') || val.includes('\n')) {
      return `"${val.replace(/"/g, '""')}"`;
    }
    return val;
  };

  return [
    headers.map(escapeCell).join(','),
    ...sampleRows.map((r) => r.map(escapeCell).join(',')),
  ].join('\n');
}

/**
 * Initiates download of sample CSV template directly in the browser.
 */
export function downloadSampleSalesOrderCsvTemplate(): void {
  const content = generateSampleSalesOrderCsvTemplate();
  const blob = new Blob([content], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.setAttribute('href', url);
  link.setAttribute('download', 'prime_choice_sales_orders_batch_template.csv');
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

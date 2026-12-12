/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  PHILIPPINE_BANK_REGISTRY,
  classifyDocumentType,
  convertParsedCheckToBankCheck,
  convertParsedPoToSalesOrder,
  evaluateCheckClearingCategory,
  normalizeBankCheckData,
  normalizeDateString,
  normalizePurchaseOrderData,
  normalizeUom,
  parseBankCheckText,
  parseCurrencyNumber,
  parseMicrLine,
  parsePurchaseOrderText,
  parseWordsToAmountPHP,
  resolveBankFromTextOrBrstn,
  runLocalDocumentParser,
  validateParsedBankCheck,
} from './documentParserEngine';
import { SAMPLE_DOCUMENT_PRESETS } from './documentParserSamples';

test('classifyDocumentType distinguishes heterogeneous PO formats and bank checks', () => {
  const tabular = SAMPLE_DOCUMENT_PRESETS.find((s) => s.id === 'po_retail_tabular')!;
  const email = SAMPLE_DOCUMENT_PRESETS.find((s) => s.id === 'po_email_narrative')!;
  const csv = SAMPLE_DOCUMENT_PRESETS.find((s) => s.id === 'po_csv_export')!;
  const json = SAMPLE_DOCUMENT_PRESETS.find((s) => s.id === 'po_json_edi')!;
  const metro = SAMPLE_DOCUMENT_PRESETS.find((s) => s.id === 'check_metrobank_corp')!;
  const bpiMc = SAMPLE_DOCUMENT_PRESETS.find((s) => s.id === 'check_bpi_discrepancy')!;

  assert.equal(classifyDocumentType(tabular).documentType, 'purchase_order');
  assert.equal(classifyDocumentType(tabular).detectedFormat, 'retail_tabular_po');

  assert.equal(classifyDocumentType(email).documentType, 'purchase_order');
  assert.equal(classifyDocumentType(email).detectedFormat, 'email_narrative_po');

  assert.equal(classifyDocumentType(csv).documentType, 'purchase_order');
  assert.equal(classifyDocumentType(csv).detectedFormat, 'csv_spreadsheet_po');

  assert.equal(classifyDocumentType(json).documentType, 'purchase_order');
  assert.equal(classifyDocumentType(json).detectedFormat, 'json_edi_po');

  assert.equal(classifyDocumentType(metro).documentType, 'bank_check');
  assert.equal(classifyDocumentType(bpiMc).documentType, 'bank_check');
  assert.equal(classifyDocumentType(bpiMc).detectedFormat, 'managers_cashiers_check');
});

test('parsePurchaseOrderText extracts Retail Tabular PO with accurate 12% VAT reconciliation', () => {
  const sample = SAMPLE_DOCUMENT_PRESETS.find((s) => s.id === 'po_retail_tabular')!;
  const res = parsePurchaseOrderText(sample.rawText, { fileName: sample.fileName });

  assert.equal(res.detectedFormat, 'retail_tabular_po');
  assert.equal(res.data.poNumber, 'PO-GMALL-2026-4418');
  assert.equal(res.data.clientCompany, 'DSG Sons Group, Inc. (Gaisano Mall of Davao)');
  assert.equal(res.data.clientTin, '004-821-390-000');
  assert.equal(res.data.branchId, 'davao_main');
  assert.equal(res.data.orderDate, '2026-11-18');
  assert.equal(res.data.requestedDeliveryDate, '2026-11-26');
  assert.equal(res.data.lineItems.length, 3);
  assert.equal(res.data.computedSubtotal, 218500);
  assert.equal(res.data.computedTaxAmount, 26220);
  assert.equal(res.data.computedTotalAmount, 244720);
  const mathAudit = res.auditChecks.find((c) => c.id === 'total_reconciliation');
  assert.equal(mathAudit?.severity, 'pass');
});

test('parsePurchaseOrderText extracts Unstructured Email PO and routes to GenSan branch', () => {
  const sample = SAMPLE_DOCUMENT_PRESETS.find((s) => s.id === 'po_email_narrative')!;
  const res = parsePurchaseOrderText(sample.rawText, { fileName: sample.fileName });

  assert.equal(res.data.poNumber, 'KCC-GES-90214');
  assert.equal(res.data.clientCompany, 'KCC Regional Supply & Trading Corp.');
  assert.equal(res.data.branchId, 'gensan');
  assert.equal(res.data.lineItems.length, 3);
  assert.equal(res.data.lineItems[0].itemCode, 'PCMC-CF-3N1');
  assert.equal(res.data.lineItems[0].quantity, 45);
  assert.equal(res.data.lineItems[0].unitPrice, 1620);
  // 45*1620 (72900) + 80*945 (75600) + 30*1890 (56700) = 205200
  assert.equal(res.data.computedSubtotal, 205200);
  assert.equal(res.data.computedTaxAmount, 24624);
  assert.equal(res.data.computedTotalAmount, 229824);
});

test('parsePurchaseOrderText handles heterogeneous CSV headers and JSON EDI VAT-inclusive mode', () => {
  const csvSample = SAMPLE_DOCUMENT_PRESETS.find((s) => s.id === 'po_csv_export')!;
  const csvRes = parsePurchaseOrderText(csvSample.rawText, { fileName: csvSample.fileName });
  assert.equal(csvRes.detectedFormat, 'csv_spreadsheet_po');
  assert.equal(csvRes.data.poNumber, 'PO-NCCC-77812');
  assert.equal(csvRes.data.lineItems.length, 3);
  // 50*1680 (84000) + 25*3450 (86250) + 40*760 (30400) = 200650
  assert.equal(csvRes.data.computedSubtotal, 200650);

  const jsonSample = SAMPLE_DOCUMENT_PRESETS.find((s) => s.id === 'po_json_edi')!;
  const jsonRes = parsePurchaseOrderText(jsonSample.rawText, { fileName: jsonSample.fileName });
  assert.equal(jsonRes.detectedFormat, 'json_edi_po');
  assert.equal(jsonRes.data.vatMode, 'inclusive');
  assert.equal(jsonRes.data.poNumber, 'EDI-MH-2026-3091');
  // 20*2350 (47000) + 30*1120 (33600) = 80600 VAT-inclusive
  assert.equal(jsonRes.data.computedTotalAmount, 80600);
  assert.equal(jsonRes.data.computedSubtotal + jsonRes.data.computedTaxAmount, 80600);
});

test('parseMicrLine and resolveBankFromTextOrBrstn decode Philippine PCHC BRSTN codes accurately', () => {
  const micr = parseMicrLine('MICR: ⑈0004928104⑈ ⑆01026-0014⑆ 007-482-910234⑈');
  assert.ok(micr);
  assert.equal(micr.checkSerialNumber, '0004928104');
  assert.equal(micr.brstnCode, '01026-0014');
  assert.equal(micr.accountNumber, '007-482-910234');
  assert.equal(micr.resolvedBankName, 'Metropolitan Bank and Trust Company (Metrobank)');

  assert.equal(resolveBankFromTextOrBrstn('', '01053-0412').shortCode, 'BDO');
  assert.equal(resolveBankFromTextOrBrstn('', '01004-0218').shortCode, 'BPI');
  assert.equal(resolveBankFromTextOrBrstn('', '01014-0001').shortCode, 'SBC');
  assert.equal(resolveBankFromTextOrBrstn('', '01035-0012').shortCode, 'LBP');
  assert.equal(resolveBankFromTextOrBrstn('', '01041-0099').shortCode, 'UBP');
});

test('parseWordsToAmountPHP converts legal check words to exact numeric amounts', () => {
  assert.equal(
    parseWordsToAmountPHP('One Hundred Eighty-Five Thousand Four Hundred Fifty Pesos and 50/100 Only'),
    185450.5
  );
  assert.equal(
    parseWordsToAmountPHP('Two Hundred Twelve Thousand Six Hundred Eighty-Eight Pesos Only'),
    212688
  );
  assert.equal(
    parseWordsToAmountPHP('Ninety-Five Thousand Four Hundred Pesos Only'),
    95400
  );
  assert.equal(
    parseWordsToAmountPHP('One Million Twenty Thousand Five Pesos and 75/100'),
    1020005.75
  );
});

test('parseBankCheckText validates current, post-dated (PDC), stale, and words-vs-figures mismatch checks', () => {
  const refDate = '2026-11-20';

  const metro = SAMPLE_DOCUMENT_PRESETS.find((s) => s.id === 'check_metrobank_corp')!;
  const metroRes = parseBankCheckText(metro.rawText, { referenceDateIso: refDate });
  assert.equal(metroRes.data.bankShortCode, 'MBTC');
  assert.equal(metroRes.data.checkNumber, '0004928104');
  assert.equal(metroRes.data.amount, 185450.5);
  assert.equal(metroRes.data.clearingCategory, 'current');
  assert.equal(metroRes.data.isCrossed, true);
  assert.equal(
    metroRes.auditChecks.every((c) => c.severity === 'pass'),
    true
  );

  const bdoPdc = SAMPLE_DOCUMENT_PRESETS.find((s) => s.id === 'check_bdo_pdc')!;
  const pdcRes = parseBankCheckText(bdoPdc.rawText, { referenceDateIso: refDate });
  assert.equal(pdcRes.data.bankShortCode, 'BDO');
  assert.equal(pdcRes.data.clearingCategory, 'post_dated');
  assert.equal(pdcRes.detectedFormat, 'post_dated_check');
  assert.equal(
    pdcRes.auditChecks.find((c) => c.id === 'clearing_window')?.severity,
    'warning'
  );

  const bpiMismatch = SAMPLE_DOCUMENT_PRESETS.find((s) => s.id === 'check_bpi_discrepancy')!;
  const mismatchRes = parseBankCheckText(bpiMismatch.rawText, { referenceDateIso: refDate });
  assert.equal(mismatchRes.data.bankShortCode, 'BPI');
  assert.equal(mismatchRes.data.checkType, 'managers_check');
  assert.equal(mismatchRes.data.amount, 94500);
  assert.equal(mismatchRes.data.wordsParsedAmount, 95400);
  assert.equal(
    mismatchRes.auditChecks.find((c) => c.id === 'amount_reconciliation')?.severity,
    'error'
  );

  assert.equal(evaluateCheckClearingCategory('2026-01-10', '2026-11-20'), 'stale');
});

test('normalizeDateString and ERP converters produce Firestore-compatible SalesOrder and BankCheckRecord', () => {
  assert.equal(normalizeDateString('11/19/2026'), '2026-11-19');
  assert.equal(normalizeDateString('20-Nov-2026'), '2026-11-20');
  assert.equal(normalizeDateString('November 5, 2026'), '2026-11-05');

  const poParsed = runLocalDocumentParser({
    rawText: SAMPLE_DOCUMENT_PRESETS[0].rawText,
    fileName: SAMPLE_DOCUMENT_PRESETS[0].fileName,
  });
  assert.equal(poParsed.documentType, 'purchase_order');
  const salesOrder = convertParsedPoToSalesOrder(poParsed.purchaseOrder!, 5, poParsed.sourceFileName);
  assert.match(salesOrder.orderNumber, /^SO-PCMC-\d{4}-0106$/);
  assert.equal(salesOrder.clientPoNumber, 'PO-GMALL-2026-4418');
  assert.equal(salesOrder.totalAmount, 244720);
  assert.equal(salesOrder.amountCentavos, 24472000);

  const checkParsed = runLocalDocumentParser({
    rawText: SAMPLE_DOCUMENT_PRESETS[4].rawText,
    fileName: SAMPLE_DOCUMENT_PRESETS[4].fileName,
    referenceDateIso: '2026-11-20',
  });
  assert.equal(checkParsed.documentType, 'bank_check');
  const checkRecord = convertParsedCheckToBankCheck(
    checkParsed.bankCheck!,
    'davao_main',
    { fileName: 'metrobank.txt', fileType: 'text/plain' },
    checkParsed.confidenceScore
  );
  assert.equal(checkRecord.checkNumber, '0004928104');
  assert.equal(checkRecord.status, 'undeposited');
  assert.equal(checkRecord.amount, 185450.5);
});

test('normalizeDateString handles ISO, ordinals, DD/MM/YYYY swap, boxed check dates, and invalid inputs', () => {
  assert.equal(normalizeDateString('2026-11-05'), '2026-11-05');
  assert.equal(normalizeDateString('2026/3/5'), '2026-03-05');
  assert.equal(normalizeDateString('November 5th, 2026'), '2026-11-05');
  assert.equal(normalizeDateString('25/11/2026'), '2026-11-25');
  assert.equal(normalizeDateString('11 20 2026'), '2026-11-20');
  assert.equal(normalizeDateString(null), '');
  assert.equal(normalizeDateString(undefined), '');
  assert.equal(normalizeDateString(''), '');
  assert.equal(normalizeDateString('not-a-date'), '');
  assert.equal(normalizeDateString('2026-13-45'), '');
});

test('parseCurrencyNumber and normalizeUom clean currency strings and unit aliases', () => {
  assert.equal(parseCurrencyNumber('₱ 185,450.50'), 185450.5);
  assert.equal(parseCurrencyNumber('PHP 42,000.00'), 42000);
  assert.equal(parseCurrencyNumber('**125,000.00**'), 125000);
  assert.equal(parseCurrencyNumber('-1,234.567'), -1234.57);
  assert.equal(parseCurrencyNumber(99.996), 100);
  assert.equal(parseCurrencyNumber(Number.NaN), 0);
  assert.equal(parseCurrencyNumber(Number.POSITIVE_INFINITY), 0);
  assert.equal(parseCurrencyNumber(null), 0);
  assert.equal(parseCurrencyNumber(''), 0);

  assert.equal(normalizeUom(null), 'pcs');
  assert.equal(normalizeUom(''), 'pcs');
  assert.equal(normalizeUom('pc'), 'pcs');
  assert.equal(normalizeUom('each'), 'pcs');
  assert.equal(normalizeUom('pcs.'), 'pcs');
  assert.equal(normalizeUom('bx'), 'boxes');
  assert.equal(normalizeUom('cs'), 'cases');
  assert.equal(normalizeUom('ctn'), 'cartons');
  assert.equal(normalizeUom('pk'), 'packs');
  assert.equal(normalizeUom('kgs'), 'kg');
  assert.equal(normalizeUom('l'), 'liters');
  assert.equal(normalizeUom('doz'), 'dozens');
  assert.equal(normalizeUom('pallets'), 'pallets');
});

test('resolveBankFromTextOrBrstn resolves every registry bank, prioritizes BRSTN, and handles unknowns', () => {
  for (const bank of PHILIPPINE_BANK_REGISTRY) {
    const byBrstn = resolveBankFromTextOrBrstn('', `${bank.brstnPrefixes[0]}-0001`);
    assert.equal(byBrstn.shortCode, bank.shortCode);
    assert.equal(byBrstn.officialName, bank.officialName);

    const byAlias = resolveBankFromTextOrBrstn(bank.aliases[0], '');
    assert.equal(byAlias.shortCode, bank.shortCode);
    assert.equal(byAlias.officialName, bank.officialName);
  }

  // BRSTN takes precedence over conflicting bank name text
  const precedence = resolveBankFromTextOrBrstn('Metrobank', '01053-0412');
  assert.equal(precedence.shortCode, 'BDO');

  const unknownNamed = resolveBankFromTextOrBrstn('Mindanao Rural Cooperative Bank', '');
  assert.equal(unknownNamed.officialName, 'Mindanao Rural Cooperative Bank');
  assert.equal(unknownNamed.shortCode, 'MRCB');

  const unidentified = resolveBankFromTextOrBrstn('', '');
  assert.equal(unidentified.officialName, 'Unidentified Bank');
  assert.equal(unidentified.shortCode, 'UB');
});

test('parseMicrLine decodes ASCII proxies, standalone numeric groups, unknown BRSTN, and invalid text', () => {
  const asciiProxy = parseMicrLine('MICR: C0004928104C A01026-0014A 007-482-910234C');
  assert.ok(asciiProxy);
  assert.equal(asciiProxy.checkSerialNumber, '0004928104');
  assert.equal(asciiProxy.brstnCode, '01026-0014');
  assert.equal(asciiProxy.accountNumber, '007-482-910234');

  const standalone = parseMicrLine('0004928104 01053-0412 007-482-910234');
  assert.ok(standalone);
  assert.equal(standalone.checkSerialNumber, '0004928104');
  assert.equal(standalone.brstnCode, '01053-0412');
  assert.equal(standalone.accountNumber, '007-482-910234');
  assert.equal(standalone.resolvedBankName, 'BDO Unibank, Inc.');

  const unknownBrstn = parseMicrLine('MICR: ⑈0001234567⑈ ⑆01999-0001⑆ 1234-5678-90⑈');
  assert.ok(unknownBrstn);
  assert.equal(unknownBrstn.brstnCode, '01999-0001');
  assert.equal(unknownBrstn.resolvedBankName, undefined);

  assert.equal(parseMicrLine(''), null);
  assert.equal(parseMicrLine('Regular invoice text without routing numbers'), null);
});

test('parseWordsToAmountPHP handles spelled centavos, Fourty, implicit one, zero, billion, and invalid phrases', () => {
  assert.equal(parseWordsToAmountPHP('Five Hundred Pesos and Fifty Centavos Only'), 500.5);
  assert.equal(parseWordsToAmountPHP('One Thousand Pesos and Twenty-Five Cents'), 1000.25);
  assert.equal(parseWordsToAmountPHP('**Fourty-Two Pesos Only**'), 42);
  assert.equal(parseWordsToAmountPHP('Hundred Pesos Only'), 100);
  assert.equal(parseWordsToAmountPHP('Thousand Pesos Only'), 1000);
  assert.equal(parseWordsToAmountPHP('Zero Pesos Only'), 0);
  assert.equal(parseWordsToAmountPHP('One Billion Pesos Only'), 1_000_000_000);
  assert.equal(parseWordsToAmountPHP(null), null);
  assert.equal(parseWordsToAmountPHP(''), null);
  assert.equal(parseWordsToAmountPHP('Pay to Cash Only'), null);
});

test('evaluateCheckClearingCategory handles exact clearing boundaries', () => {
  const ref = '2026-11-20';
  assert.equal(evaluateCheckClearingCategory('2026-11-20', ref), 'current');
  assert.equal(evaluateCheckClearingCategory('2026-11-21', ref), 'post_dated');
  // 180 days before 2026-11-20 is 2026-05-24
  assert.equal(evaluateCheckClearingCategory('2026-05-24', ref), 'current');
  // 181 days before 2026-11-20 is 2026-05-23
  assert.equal(evaluateCheckClearingCategory('2026-05-23', ref), 'stale');
  assert.equal(evaluateCheckClearingCategory('', ref), 'unknown_date');
  assert.equal(evaluateCheckClearingCategory('11/20/2026', ref), 'unknown_date');
});

test('classifyDocumentType handles binary media, JSON checks, MICR-only records, PDC, and TSV', () => {
  const scannedCheck = classifyDocumentType({
    rawText: '',
    fileName: 'metrobank_check_scan.jpg',
    mimeType: 'image/jpeg',
  });
  assert.equal(scannedCheck.documentType, 'bank_check');
  assert.equal(scannedCheck.detectedFormat, 'multimodal_scanned_check');

  const scannedPo = classifyDocumentType({
    rawText: '',
    fileName: 'purchase_order_scan.pdf',
    mimeType: 'application/pdf',
  });
  assert.equal(scannedPo.documentType, 'purchase_order');
  assert.equal(scannedPo.detectedFormat, 'multimodal_scanned_po');

  const jsonCheck = classifyDocumentType({
    rawText: '{"checkNumber":"0001234","payee":"Prime Choice Marketing","brstn":"01026-0014"}',
    fileName: 'payload.json',
  });
  assert.equal(jsonCheck.documentType, 'bank_check');

  const micrOnly = classifyDocumentType({
    rawText: 'MICR: ⑈0004928104⑈ ⑆01026-0014⑆ 007-482-910234⑈',
  });
  assert.equal(micrOnly.documentType, 'bank_check');
  assert.equal(micrOnly.detectedFormat, 'micr_check_record');

  const pdcDoc = classifyDocumentType({
    rawText: 'BDO Check No. 0018842091\nPost-Dated Check (PDC)\nPay to the order of Prime Choice',
  });
  assert.equal(pdcDoc.documentType, 'bank_check');
  assert.equal(pdcDoc.detectedFormat, 'post_dated_check');

  const tsvPo = classifyDocumentType({
    rawText: 'SKU\tDescription\tQty\tUnitPrice\nPCMC-1\tOil\t10\t1000',
    fileName: 'orders.tsv',
  });
  assert.equal(tsvPo.documentType, 'purchase_order');
  assert.equal(tsvPo.detectedFormat, 'csv_spreadsheet_po');
});

test('parsePurchaseOrderText handles spaced tables, parenthetical SKUs, TSV, JSON EDI variants, VAT modes, email filtering, and audit checks', () => {
  // Pattern 2 spaced columns + parenthetical SKU narrative + VAT-Exempt
  const spacedAndNarrative = [
    'PURCHASE ORDER',
    'PO#: PO-EX-1001',
    'Company: Koronadal Agri Corp',
    'To: orders@primechoice.ph',
    'From: buyer@koronadal-agri.ph',
    'Ship To: National Highway, Koronadal City, South Cotabato 9506',
    'VAT-Exempt Supply',
    'PCMC-204   Premium Jasmine Rice 25kg   40   sacks   1,380.00   55,200.00',
    '1) 25 cases of Canned Sardines (SKU: SRD-155) - PHP 980/case',
    'Less Discount: PHP 500.00',
  ].join('\n');

  const res1 = parsePurchaseOrderText(spacedAndNarrative, {
    ownMailboxEmail: 'orders@primechoice.ph',
  });
  assert.equal(res1.data.branchId, 'gensan');
  assert.equal(res1.data.clientEmail, 'buyer@koronadal-agri.ph');
  assert.equal(res1.data.vatMode, 'exempt');
  assert.equal(res1.data.lineItems.length, 2);
  assert.equal(res1.data.lineItems[0].itemCode, 'PCMC-204');
  assert.equal(res1.data.lineItems[1].itemCode, 'SRD-155');
  assert.equal(res1.data.lineItems[1].unitPrice, 980);
  // 40*1380 (55200) + 25*980 (24500) = 79700 - 500 = 79200
  assert.equal(res1.data.computedSubtotal, 79700);
  assert.equal(res1.data.computedTaxAmount, 0);
  assert.equal(res1.data.computedDiscountAmount, 500);
  assert.equal(res1.data.computedTotalAmount, 79200);

  // TSV spreadsheet PO routing to Tagum -> davao_main
  const tsvText = [
    'PO Number\tCompany\tCity\tSKU\tDescription\tQty\tUOM\tUnitPrice',
    'PO-TSV-22\tTagum Mart\tTagum City\tPCMC-01\tCooking Oil 1L\t10\tcases\t1000',
  ].join('\n');
  const tsvRes = parsePurchaseOrderText(tsvText, { fileName: 'batch.tsv' });
  assert.equal(tsvRes.detectedFormat, 'csv_spreadsheet_po');
  assert.equal(tsvRes.data.branchId, 'davao_main');
  assert.equal(tsvRes.data.computedSubtotal, 10000);

  // JSON EDI: array root, exempt mode, discount, unitPrice back-calculated from lineTotal
  const jsonArray = JSON.stringify([
    {
      poNumber: 'EDI-ARR-99',
      company: 'Digos Trading',
      vatMode: 'exempt',
      discount: 1000,
      deliveryAddress: 'Rizal Ave, Digos City',
      items: [{ sku: 'SKU-A', description: 'Sugar', qty: 10, lineTotal: 25000 }],
    },
  ]);
  const jsonRes = parsePurchaseOrderText(jsonArray);
  assert.equal(jsonRes.detectedFormat, 'json_edi_po');
  assert.equal(jsonRes.data.lineItems[0].unitPrice, 2500);
  assert.equal(jsonRes.data.computedSubtotal, 25000);
  assert.equal(jsonRes.data.computedDiscountAmount, 1000);
  assert.equal(jsonRes.data.computedTaxAmount, 0);
  assert.equal(jsonRes.data.computedTotalAmount, 24000);

  // Malformed JSON falls back cleanly without throwing
  const badJsonRes = parsePurchaseOrderText('{bad json\nPO#: PO-FALLBACK-1\nCompany: Fallback Co');
  assert.equal(badJsonRes.data.poNumber, 'PO-FALLBACK-1');

  // Auto-inferred VAT-inclusive when statedTotalAmount equals raw line sum
  const inferredInclusive = parsePurchaseOrderText(
    [
      'PO#: PO-INC-5',
      'Company: Davao Buyer',
      '- 10 cases Milk @ PHP 1,120.00',
      'Grand Total: PHP 11,200.00',
    ].join('\n')
  );
  assert.equal(inferredInclusive.data.vatMode, 'inclusive');
  assert.equal(inferredInclusive.data.computedTotalAmount, 11200);

  // Audit check errors/warnings: missing PO, missing company, no items, missing price, total mismatch
  const emptyPo = parsePurchaseOrderText('Hello, please send quote.');
  assert.equal(emptyPo.auditChecks.find((c) => c.id === 'po_number')?.severity, 'warning');
  assert.equal(emptyPo.auditChecks.find((c) => c.id === 'client_company')?.severity, 'error');
  assert.equal(emptyPo.auditChecks.find((c) => c.id === 'line_items')?.severity, 'error');
  assert.ok(emptyPo.confidenceScore >= 45);

  const mismatchAndZeroPrice = parsePurchaseOrderText(
    [
      'PO#: PO-WARN-1',
      'Company: Test Buyer',
      '- 5 boxes Mystery Item',
      'Grand Total: PHP 5,000.00',
    ].join('\n')
  );
  assert.equal(mismatchAndZeroPrice.auditChecks.find((c) => c.id === 'line_items')?.severity, 'warning');
  assert.equal(
    mismatchAndZeroPrice.auditChecks.find((c) => c.id === 'total_reconciliation')?.severity,
    'warning'
  );
});

test('parseBankCheckText covers cashier/government/personal checks, MICR-only, and all audit failure modes', () => {
  const refDate = '2026-11-20';

  const cashiers = parseBankCheckText(
    [
      "RCBC CASHIER'S CHECK",
      'Check No.: 1234567',
      'Date: 2026-11-19',
      'Pay to the order of: Prime Choice Marketing Corp',
      'Amount: PHP 10,000.00',
      'Amount in Words: Ten Thousand Pesos Only',
    ].join('\n'),
    { referenceDateIso: refDate }
  );
  assert.equal(cashiers.data.checkType, 'cashiers_check');
  assert.equal(cashiers.detectedFormat, 'managers_cashiers_check');

  const gov = parseBankCheckText(
    [
      'Land Bank of the Philippines - Treasury MDS Check',
      'Check No.: 7654321',
      'Date: 2026-11-19',
      'Pay to the order of: Prime Choice Marketing Corporation',
      'Amount: PHP 50,000.00',
    ].join('\n'),
    { referenceDateIso: refDate }
  );
  assert.equal(gov.data.checkType, 'government_check');

  const personal = parseBankCheckText(
    [
      'UnionBank Personal Check',
      'Check No.: 9988776',
      'Date: 2026-11-19',
      'Pay to the order of: Juan Dela Cruz',
      'Amount: PHP 5,000.00',
    ].join('\n'),
    { referenceDateIso: refDate }
  );
  assert.equal(personal.data.checkType, 'personal_check');
  assert.equal(personal.auditChecks.find((c) => c.id === 'payee_verification')?.severity, 'warning');

  const micrOnly = parseBankCheckText('MICR: ⑈0004928104⑈ ⑆01026-0014⑆ 007-482-910234⑈', {
    referenceDateIso: refDate,
  });
  assert.equal(micrOnly.detectedFormat, 'micr_check_record');
  assert.equal(micrOnly.auditChecks.find((c) => c.id === 'payee_verification')?.severity, 'error');
  assert.equal(micrOnly.auditChecks.find((c) => c.id === 'amount_reconciliation')?.severity, 'error');
  assert.equal(micrOnly.auditChecks.find((c) => c.id === 'clearing_window')?.severity, 'warning');

  const staleAndUnidentified = parseBankCheckText(
    [
      'Check No.: 123',
      'Date: 2026-01-01',
      'Pay to the order of: Prime Choice Marketing Corporation',
      'Amount: PHP 1,000.00',
      'Amount in Words: Pay to Cash Only',
    ].join('\n'),
    { referenceDateIso: refDate }
  );
  assert.equal(staleAndUnidentified.auditChecks.find((c) => c.id === 'check_serial')?.severity, 'error');
  assert.equal(staleAndUnidentified.auditChecks.find((c) => c.id === 'clearing_window')?.severity, 'error');
  assert.equal(staleAndUnidentified.auditChecks.find((c) => c.id === 'amount_reconciliation')?.severity, 'warning');

  const unidentifiedChecks = validateParsedBankCheck(
    normalizeBankCheckData({ bankName: '', brstnCode: '', checkNumber: '000123456' }, refDate)
  );
  assert.equal(unidentifiedChecks.find((c) => c.id === 'bank_identity')?.severity, 'warning');
});

test('normalizers, runLocalDocumentParser, and ERP converters preserve invariants and remarks', () => {
  const normPo = normalizePurchaseOrderData(
    {
      poNumber: 'PO-NORM-1',
      clientCompany: 'Test Corp',
      vatMode: 'inclusive',
      statedDiscountAmount: 120,
      lineItems: [
        {
          id: '1',
          itemCode: 'SKU-1',
          description: 'Item 1',
          quantity: 2,
          uom: 'bx',
          unitPrice: 620,
          lineTotal: 1240,
        },
      ],
    },
    'gensan'
  );
  assert.equal(normPo.branchId, 'gensan');
  assert.equal(normPo.lineItems[0].uom, 'boxes');
  // 1240 - 120 = 1120 inclusive -> 1000 subtotal + 120 tax
  assert.equal(normPo.computedTotalAmount, 1120);
  assert.equal(normPo.computedSubtotal, 1000);
  assert.equal(normPo.computedTaxAmount, 120);

  const normCheck = normalizeBankCheckData(
    {
      payee: '**Prime Choice Marketing Corp**',
      amount: 2500,
      micrLine: '⑈0004928104⑈ ⑆01026-0014⑆ 007-482-910234⑈',
      checkDate: '2026-11-20',
    },
    '2026-11-20'
  );
  assert.equal(normCheck.payee, 'Prime Choice Marketing Corp');
  assert.equal(normCheck.checkNumber, '0004928104');
  assert.equal(normCheck.brstnCode, '01026-0014');
  assert.equal(normCheck.accountNumber, '007-482-910234');
  assert.equal(normCheck.bankShortCode, 'MBTC');
  assert.ok(normCheck.amountInWords.length > 0);

  const longText = 'Check No.: 0004928104\n' + 'A'.repeat(600);
  const forcedPo = runLocalDocumentParser({
    rawText: longText,
    forcedType: 'purchase_order',
    defaultBranch: 'gensan',
  });
  assert.equal(forcedPo.documentType, 'purchase_order');
  assert.equal(forcedPo.rawTextExcerpt?.length, 500);

  const exemptOrder = convertParsedPoToSalesOrder(
    {
      ...normPo,
      vatMode: 'exempt',
      computedSubtotal: 10000,
      computedTaxAmount: 0,
      computedDiscountAmount: 0,
      computedTotalAmount: 10000,
      clientTin: '123-456-789-000',
      notes: 'Rush',
    },
    0,
    'po.csv'
  );
  assert.equal(exemptOrder.vatRate, 0);
  assert.equal(exemptOrder.withholdingTaxAmount, 100);
  assert.equal(exemptOrder.netReceivableAmount, 9900);
  assert.equal(exemptOrder.notes, 'Rush | TIN: 123-456-789-000 | Parsed via Document Engine from po.csv');

  const checkRecWithMeta = convertParsedCheckToBankCheck(
    {
      ...normCheck,
      isCrossed: true,
      clearingCategory: 'post_dated',
      signatories: 'J. Doe',
      remarks: 'Inv #1',
    },
    'gensan',
    { fileName: 'chk.png', fileType: 'image/png' },
    91
  );
  assert.ok(checkRecWithMeta.remarks?.includes('Inv #1'));
  assert.ok(checkRecWithMeta.remarks?.includes('BRSTN: 01026-0014'));
  assert.ok(checkRecWithMeta.remarks?.includes('Crossed (A/C Payee Only)'));
  assert.ok(checkRecWithMeta.remarks?.includes('Post-Dated Check (PDC)'));
  assert.ok(checkRecWithMeta.remarks?.includes('Signatories: J. Doe'));
  assert.equal(checkRecWithMeta.confidenceScore, 91);
  assert.equal(checkRecWithMeta.sourceDocument?.fileName, 'chk.png');

  const checkRecNoMeta = convertParsedCheckToBankCheck(
    { ...normCheck, clearingCategory: 'stale' },
    'davao_main'
  );
  assert.ok(checkRecNoMeta.remarks?.includes('WARNING: Stale Check (>180 days)'));
  assert.equal(checkRecNoMeta.sourceDocument, undefined);
});

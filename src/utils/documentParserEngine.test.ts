/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyDocumentType,
  convertParsedCheckToBankCheck,
  convertParsedPoToSalesOrder,
  evaluateCheckClearingCategory,
  normalizeDateString,
  parseBankCheckText,
  parseMicrLine,
  parsePurchaseOrderText,
  parseWordsToAmountPHP,
  resolveBankFromTextOrBrstn,
  runLocalDocumentParser,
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

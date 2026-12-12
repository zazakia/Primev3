import test from 'node:test';
import assert from 'node:assert/strict';
import * as XLSX from 'xlsx';
import {
  base64UrlToStandardBase64,
  buildAttachmentDataUrl,
  classifyEmailAttachment,
  formatAttachmentSize,
  hasPurchaseOrderSignalsInEmail,
} from './emailAttachmentUtils';
import {
  convertOfficeOrTextBufferToText,
  isInvalidMediaErrorMessage,
  isQuotaExhaustedErrorMessage,
  parseRetryDelayMs,
  validateAndSniffBinaryAttachment,
} from '../../server/emailAttachmentParser';

test('classifyEmailAttachment accepts PDF, images, Excel, CSV, Word, JSON, XML, HTML, and TXT', () => {
  const cases = [
    { name: 'PO-SM-88492.pdf', mime: 'application/pdf', size: 120_000, cat: 'pdf' },
    { name: 'scanned_po_photo.jpg', mime: 'image/jpeg', size: 420_000, cat: 'image' },
    { name: 'purchase_order.png', mime: 'application/octet-stream', size: 210_000, cat: 'image' },
    { name: 'client_order.webp', mime: 'image/webp', size: 180_000, cat: 'image' },
    { name: 'SM_Order_Sheet.xlsx', mime: 'application/octet-stream', size: 45_000, cat: 'spreadsheet' },
    { name: 'legacy_po.xls', mime: 'application/vnd.ms-excel', size: 32_000, cat: 'spreadsheet' },
    { name: 'po_items.csv', mime: 'text/csv', size: 4_500, cat: 'spreadsheet' },
    { name: 'Order_Request.docx', mime: 'application/octet-stream', size: 55_000, cat: 'word' },
    { name: 'edi_order.json', mime: 'application/json', size: 2_800, cat: 'structured' },
    { name: 'po_feed.xml', mime: 'application/xml', size: 3_100, cat: 'structured' },
    { name: 'order_notes.txt', mime: 'text/plain', size: 1_200, cat: 'text' },
  ];

  for (const c of cases) {
    const res = classifyEmailAttachment(c.name, c.mime, c.size, false);
    assert.equal(res.isSupportedForPoCheck, true, `Expected ${c.name} to be supported`);
    assert.equal(res.category, c.cat, `Expected ${c.name} category to be ${c.cat}`);
  }
});

test('classifyEmailAttachment skips tiny inline signature logos, unsupported files, and oversized attachments', () => {
  const inlineLogo = classifyEmailAttachment('image001.png', 'image/png', 2_400, true);
  assert.equal(inlineLogo.isSupportedForPoCheck, false);

  const calendarInvite = classifyEmailAttachment('meeting.ics', 'text/calendar', 1_500, false);
  assert.equal(calendarInvite.isSupportedForPoCheck, false);

  const executable = classifyEmailAttachment('installer.exe', 'application/octet-stream', 500_000, false);
  assert.equal(executable.isSupportedForPoCheck, false);

  const hugePdf = classifyEmailAttachment('catalog.pdf', 'application/pdf', 20 * 1024 * 1024, false);
  assert.equal(hugePdf.isSupportedForPoCheck, false);
});

test('base64UrlToStandardBase64 and buildAttachmentDataUrl produce valid padded data URLs', () => {
  const b64url = Buffer.from('Hello PO World!', 'utf-8')
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
  const std = base64UrlToStandardBase64(b64url);
  assert.equal(Buffer.from(std, 'base64').toString('utf-8'), 'Hello PO World!');
  assert.equal(buildAttachmentDataUrl('application/pdf', std), `data:application/pdf;base64,${std}`);
  assert.equal(formatAttachmentSize(1536), '1.5 KB');
});

test('hasPurchaseOrderSignalsInEmail accepts PO emails and rejects generic newsletters', () => {
  assert.equal(
    hasPurchaseOrderSignalsInEmail(
      'Purchase Order #PO-2026-8841 - SM Davao',
      'Please deliver 50 boxes of cooking oil to J.P. Laurel Ave.'
    ),
    true
  );
  assert.equal(
    hasPurchaseOrderSignalsInEmail(
      'Weekly Newsletter & Promo Deals',
      'Click here to unsubscribe or view in browser for our latest catalog.'
    ),
    false
  );
});

test('convertOfficeOrTextBufferToText extracts real Excel (.xlsx), CSV, HTML, and RTF buffers cleanly', async () => {
  // Build a real in-memory .xlsx workbook buffer
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet([
    ['PO Number', 'SKU', 'Description', 'Qty', 'UOM', 'Unit Price'],
    ['PO-XLSX-772', 'PCMC-OIL-01', 'Palm Cooking Oil 1L', 40, 'cases', 1250],
    ['PO-XLSX-772', 'PCMC-RICE-25', 'Jasmine Rice 25kg', 25, 'sacks', 1380],
  ]);
  XLSX.utils.book_append_sheet(wb, ws, 'PurchaseOrder');
  const xlsxBuf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;

  const xlsxOut = await convertOfficeOrTextBufferToText(
    xlsxBuf,
    'SM_PO_772.xlsx',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  );
  assert.equal(xlsxOut.category, 'spreadsheet');
  assert.ok(xlsxOut.text.includes('PO-XLSX-772'));
  assert.ok(xlsxOut.text.includes('Palm Cooking Oil 1L'));
  assert.ok(xlsxOut.text.includes('Jasmine Rice 25kg'));

  const htmlBuf = Buffer.from(
    '<html><body><h1>Purchase Order PO-HTML-90</h1><table><tr><td>PCMC-01</td><td>Sugar 50kg</td><td>10</td><td>2400</td></tr></table></body></html>',
    'utf-8'
  );
  const htmlOut = await convertOfficeOrTextBufferToText(htmlBuf, 'po.html', 'text/html');
  assert.ok(htmlOut.text.includes('PO-HTML-90'));
  assert.ok(htmlOut.text.includes('Sugar 50kg'));

  const rtfBuf = Buffer.from('{\\rtf1\\ansi Purchase Order PO-RTF-55\\par 10 cases Sardines @ PHP 980}', 'utf-8');
  const rtfOut = await convertOfficeOrTextBufferToText(rtfBuf, 'order.rtf', 'application/rtf');
  assert.ok(rtfOut.text.includes('PO-RTF-55'));
  assert.ok(rtfOut.text.includes('Sardines'));
});

test('validateAndSniffBinaryAttachment validates PDF/PNG/JPEG magic bytes and gracefully rejects empty, GIF, BMP, and corrupted binaries', () => {
  const validPdf = Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(64, 0x20)]);
  assert.deepEqual(validateAndSniffBinaryAttachment(validPdf, 'application/pdf', 'po.pdf'), {
    valid: true,
    sniffedMime: 'application/pdf',
  });

  const validPng = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    Buffer.alloc(64, 0x01),
  ]);
  // Even if declared as image/jpeg, magic bytes sniff exact PNG MIME
  assert.deepEqual(validateAndSniffBinaryAttachment(validPng, 'image/jpeg', 'scan.jpg'), {
    valid: true,
    sniffedMime: 'image/png',
  });

  const emptyBuf = Buffer.alloc(8);
  assert.equal(validateAndSniffBinaryAttachment(emptyBuf, 'application/pdf', 'empty.pdf').valid, false);

  const gifBuf = Buffer.concat([Buffer.from('GIF89a'), Buffer.alloc(64, 0x00)]);
  assert.equal(validateAndSniffBinaryAttachment(gifBuf, 'image/gif', 'anim.gif').valid, false);

  const corruptBinary = Buffer.from([0x00, 0x01, 0x02, 0xff, 0xfe, ...new Array(40).fill(0x80)]);
  assert.equal(
    validateAndSniffBinaryAttachment(corruptBinary, 'application/pdf', 'broken.pdf').valid,
    false
  );

  // Misnamed HTML saved as .pdf rescues clean text instead of crashing Gemini
  const disguisedHtml = Buffer.from(
    '<html><body><h1>Purchase Order PO-992</h1><p>10 cases Oil @ 1200</p></body></html>',
    'utf-8'
  );
  const rescued = validateAndSniffBinaryAttachment(disguisedHtml, 'application/pdf', 'po.pdf');
  assert.equal(rescued.valid, true);
  assert.ok(rescued.fallbackText?.includes('PO-992'));
});

test('quota & invalid media error classifiers detect 429 RESOURCE_EXHAUSTED and 400 INVALID_ARGUMENT accurately', () => {
  const err429 = '{"error":{"code":429,"status":"RESOURCE_EXHAUSTED","details":[{"retryDelay":"63150s"}]}}';
  assert.equal(isQuotaExhaustedErrorMessage(err429), true);
  assert.equal(parseRetryDelayMs(err429), 30 * 60 * 1000); // capped at 30 min

  const err400 =
    '{"error":{"code":400,"message":"Unable to process input: the file or media data is empty, corrupted, or malformed.","status":"INVALID_ARGUMENT"}}';
  assert.equal(isInvalidMediaErrorMessage(err400), true);
  assert.equal(isQuotaExhaustedErrorMessage(err400), false);
});

test('validateAndSniffBinaryAttachment detects JPEG, WEBP, HEIC/HEIF and rejects BMP/TIFF', () => {
  const validJpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(40, 0x11)]);
  assert.deepEqual(validateAndSniffBinaryAttachment(validJpeg, 'application/octet-stream', 'photo.jpg'), {
    valid: true,
    sniffedMime: 'image/jpeg',
  });

  const validWebp = Buffer.concat([
    Buffer.from('RIFF'),
    Buffer.from([0x24, 0x00, 0x00, 0x00]),
    Buffer.from('WEBP'),
    Buffer.alloc(32, 0x00),
  ]);
  assert.deepEqual(validateAndSniffBinaryAttachment(validWebp, 'image/webp', 'scan.webp'), {
    valid: true,
    sniffedMime: 'image/webp',
  });

  const validHeic = Buffer.concat([
    Buffer.from([0x00, 0x00, 0x00, 0x18]),
    Buffer.from('ftypheic'),
    Buffer.alloc(32, 0x00),
  ]);
  assert.deepEqual(validateAndSniffBinaryAttachment(validHeic, 'image/heic', 'iphone.heic'), {
    valid: true,
    sniffedMime: 'image/heic',
  });

  const validHeif = Buffer.concat([
    Buffer.from([0x00, 0x00, 0x00, 0x18]),
    Buffer.from('ftypmif1'),
    Buffer.alloc(32, 0x00),
  ]);
  assert.deepEqual(validateAndSniffBinaryAttachment(validHeif, 'image/heif', 'photo.heif'), {
    valid: true,
    sniffedMime: 'image/heif',
  });

  const bmpBuf = Buffer.concat([Buffer.from('BM'), Buffer.alloc(40, 0x00)]);
  assert.equal(validateAndSniffBinaryAttachment(bmpBuf, 'image/bmp', 'scan.bmp').valid, false);

  const tiffLe = Buffer.concat([Buffer.from([0x49, 0x49, 0x2a, 0x00]), Buffer.alloc(40, 0x00)]);
  assert.equal(validateAndSniffBinaryAttachment(tiffLe, 'image/tiff', 'scan1.tiff').valid, false);

  const tiffBe = Buffer.concat([Buffer.from([0x4d, 0x4d, 0x00, 0x2a]), Buffer.alloc(40, 0x00)]);
  assert.equal(validateAndSniffBinaryAttachment(tiffBe, 'image/tiff', 'scan2.tiff').valid, false);
});

test('convertOfficeOrTextBufferToText handles CSV/TSV passthrough, JSON/XML/TXT, and unsupported binaries', async () => {
  const csvText = 'SKU,Qty\nPCMC-1,10';
  const csvOut = await convertOfficeOrTextBufferToText(Buffer.from(csvText, 'utf-8'), 'po.csv', 'text/csv');
  assert.equal(csvOut.category, 'spreadsheet');
  assert.equal(csvOut.text, csvText);

  const jsonText = '{"poNumber":"PO-123"}';
  const jsonOut = await convertOfficeOrTextBufferToText(
    Buffer.from(jsonText, 'utf-8'),
    'po.json',
    'application/json'
  );
  assert.equal(jsonOut.category, 'structured');
  assert.equal(jsonOut.text, jsonText);

  const txtOut = await convertOfficeOrTextBufferToText(
    Buffer.from('  PO-TXT-88  ', 'utf-8'),
    'notes.txt',
    'text/plain'
  );
  assert.equal(txtOut.category, 'text');
  assert.equal(txtOut.text, 'PO-TXT-88');

  const unsupportedOut = await convertOfficeOrTextBufferToText(
    Buffer.alloc(64, 0x00),
    'app.exe',
    'application/octet-stream'
  );
  assert.equal(unsupportedOut.text, '');
});

test('parseRetryDelayMs enforces 60s floor, parses retry-in seconds, and falls back to 15m default', () => {
  assert.equal(parseRetryDelayMs('Please retry in 120s.'), 120_000);
  assert.equal(parseRetryDelayMs('{"retryDelay":"10s"}'), 60_000);
  assert.equal(parseRetryDelayMs('429 RESOURCE_EXHAUSTED without explicit delay'), 15 * 60 * 1000);
});

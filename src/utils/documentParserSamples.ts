/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { SampleDocumentPreset } from '../types/documentParser';

export const SAMPLE_DOCUMENT_PRESETS: SampleDocumentPreset[] = [
  {
    id: 'po_retail_tabular',
    title: 'Gaisano Mall Retail Tabular PO',
    subtitle: 'Structured pipe-delimited supermarket PO · 12% VAT Exclusive · Davao Main',
    documentType: 'purchase_order',
    formatTag: 'Tabular PO',
    fileName: 'PO-GMALL-2026-4418.txt',
    mimeType: 'text/plain',
    rawText: `PURCHASE ORDER
P.O. No.: PO-GMALL-2026-4418
P.O. Date: November 18, 2026
Delivery Date: 2026-11-26
Buyer Company: DSG Sons Group, Inc. (Gaisano Mall of Davao)
Contact Person: Marisol Villanueva
Email: procurement@gmalldavao.ph
Phone: +63 917 842 9104
TIN: 004-821-390-000
Ship To: Receiving Bay 3, J.P. Laurel Ave, Bajada, Davao City, Davao del Sur 8000
Payment Terms: 30 Days Net

| SKU | ITEM DESCRIPTION | QTY | UOM | UNIT COST | EXTENDED |
| --- | --- | --- | --- | --- | --- |
| PCMC-OIL-1L | Golden Palm Cooking Oil 1L (12s) | 60 | cases | 1,450.00 | 87,000.00 |
| PCMC-SRD-155 | Choice Sardines in Tomato Sauce 155g (100s) | 35 | cases | 2,180.00 | 76,300.00 |
| PCMC-RCE-25K | Premium Dinorado Rice 25kg | 40 | sacks | 1,380.00 | 55,200.00 |

Subtotal: PHP 218,500.00
12% VAT: PHP 26,220.00
Grand Total: PHP 244,720.00
Notes: Deliver before 10:00 AM with BIR 2307 acknowledgment copy.`,
  },
  {
    id: 'po_email_narrative',
    title: 'Unstructured Client Email PO',
    subtitle: 'Free-form email body from General Santos distributor · Auto branch routing',
    documentType: 'purchase_order',
    formatTag: 'Email Body',
    fileName: 'email-po-soccksargen.eml',
    mimeType: 'text/plain',
    rawText: `From: Carlo Mendoza <cmendoza@kccgensan-supply.ph>
Company: KCC Regional Supply & Trading Corp.
Phone: 0918-655-4402
PO#: KCC-GES-90214
Order Date: 11/19/2026
Deliver By: 11/28/2026
Deliver To: Warehouse B, Jose Catolico Sr. Ave, Lagao, General Santos City, South Cotabato 9500
Terms: 45 Days Net

Hi Prime Choice team,
Please process our replenishment order for General Santos depot:
- 45 boxes PCMC-CF-3N1 Classic 3-in-1 Coffee Mix (240s) @ ₱1,620.00
- 80 cases PCMC-NDL-65 Instant Pancit Canton Pack (72s) @ ₱945.00
- 30 cartons PCMC-DTG-1K Powder Detergent 1kg (24s) @ ₱1,890.00

Remarks: Please coordinate dock slot with GenSan Warehouse Supervisor upon dispatch.`,
  },
  {
    id: 'po_csv_export',
    title: 'Client ERP CSV Export PO',
    subtitle: 'Heterogeneous CSV headers (OrderRef, SKU_Code, OrderQty, UnitCost)',
    documentType: 'purchase_order',
    formatTag: 'CSV Export',
    fileName: 'nccc_procurement_batch.csv',
    mimeType: 'text/csv',
    rawText: `OrderRef,Buyer,Attn,Email,Phone,ShipTo,City,Province,OrderDate,DeliveryDate,Terms,SKU_Code,ItemDesc,OrderQty,Unit,UnitCost
PO-NCCC-77812,LTS Supermarkets Inc. (NCCC),Elena Bautista,ebautista@nccc.com.ph,+63 920 441 7720,"Km 7, McArthur Highway, Bangkal",Davao City,Davao del Sur,2026-11-19,2026-11-25,30 Days Net,PCMC-MLK-370,Evaporated Filled Milk 370ml (48s),50,cases,1680.00
PO-NCCC-77812,LTS Supermarkets Inc. (NCCC),Elena Bautista,ebautista@nccc.com.ph,+63 920 441 7720,"Km 7, McArthur Highway, Bangkal",Davao City,Davao del Sur,2026-11-19,2026-11-25,30 Days Net,PCMC-SGR-50K,Refined White Sugar 50kg,25,sacks,3450.00
PO-NCCC-77812,LTS Supermarkets Inc. (NCCC),Elena Bautista,ebautista@nccc.com.ph,+63 920 441 7720,"Km 7, McArthur Highway, Bangkal",Davao City,Davao del Sur,2026-11-19,2026-11-25,30 Days Net,PCMC-SOY-1L,Premium Soy Sauce 1L (12s),40,boxes,760.00`,
  },
  {
    id: 'po_json_edi',
    title: 'B2B Portal JSON / EDI Payload',
    subtitle: 'Machine-generated JSON PO with VAT-inclusive pricing mode',
    documentType: 'purchase_order',
    formatTag: 'JSON / EDI',
    fileName: 'edi_po_mindanao_hotel.json',
    mimeType: 'application/json',
    rawText: JSON.stringify(
      {
        purchaseOrderNumber: 'EDI-MH-2026-3091',
        poDate: '2026-11-20',
        requestedDeliveryDate: '2026-11-27',
        currency: 'PHP',
        vatMode: 'inclusive',
        paymentTerms: '15 Days Net',
        buyer: {
          company: 'Mindanao Grand Hospitality Group Inc.',
          contactName: 'Ramoncito Aquino',
          email: 'purchasing@mindanaogrand.ph',
          phone: '+63 917 501 8832',
          tin: '009-442-118-000',
        },
        shipTo: {
          address: 'Lanang Business Park, J.P. Laurel Ave',
          city: 'Davao City',
          province: 'Davao del Sur',
          postalCode: '8000',
        },
        items: [
          {
            sku: 'PCMC-BVR-20L',
            description: 'Purified Commercial Kitchen Oil 20L Carboy',
            qty: 20,
            unit: 'units',
            unitPrice: 2350,
          },
          {
            sku: 'PCMC-FLR-25K',
            description: 'All-Purpose Baker Flour 25kg',
            qty: 30,
            unit: 'sacks',
            unitPrice: 1120,
          },
        ],
        grandTotal: 80600,
        notes: 'VAT-inclusive contract rates per Q4 hospitality supply agreement.',
      },
      null,
      2
    ),
  },
  {
    id: 'check_metrobank_corp',
    title: 'Metrobank Corporate Check + MICR',
    subtitle: 'BRSTN 01026 · Matching legal words & figures · Current clearing',
    documentType: 'bank_check',
    formatTag: 'Metrobank Check',
    fileName: 'metrobank_check_0004928104.txt',
    mimeType: 'text/plain',
    rawText: `METROPOLITAN BANK AND TRUST COMPANY
Branch: Davao Monteverde Branch
Check No.: 0004928104
Date: November 18, 2026
Account Name: DSG Sons Group, Inc.
Account No.: 007-482-910234
A/C PAYEE ONLY (Crossed Check)

PAY TO THE ORDER OF: Prime Choice Marketing Corporation
Amount: PHP 185,450.50
Amount in Words: One Hundred Eighty-Five Thousand Four Hundred Fifty Pesos and 50/100 Only
Authorized Signatories: Roberto G. Tan / Marisol Villanueva
Memo: Settlement for PO-GMALL-2026-4418 (Net of 1% BIR 2307 EWT)
MICR: ⑈0004928104⑈ ⑆01026-0014⑆ 007-482-910234⑈`,
  },
  {
    id: 'check_bdo_pdc',
    title: 'BDO Unibank Post-Dated Check (PDC)',
    subtitle: 'BRSTN 01053 auto-detected from MICR · Triggers PDC vault-hold alert',
    documentType: 'bank_check',
    formatTag: 'BDO PDC',
    fileName: 'bdo_pdc_check_0018842091.txt',
    mimeType: 'text/plain',
    rawText: `BDO UNIBANK, INC.
Branch: General Santos Santiago Blvd Branch
Check Number: 0018842091
Check Date: 2026-12-20
Issuer Name: KCC Regional Supply & Trading Corp.
PAY TO THE ORDER OF: Prime Choice Marketing Corporation
Amount: ₱212,688.00
Amount in Words: Two Hundred Twelve Thousand Six Hundred Eighty-Eight Pesos Only
Remarks: 30-day PDC for GenSan replenishment delivery KCC-GES-90214
MICR: ⑈0018842091⑈ ⑆01053-0412⑆ 00412-8019-221⑈`,
  },
  {
    id: 'check_bpi_discrepancy',
    title: "BPI Manager's Check (Audit Discrepancy)",
    subtitle: 'Demonstrates Words-vs-Figures mismatch detection (₱94,500 vs ₱95,400)',
    documentType: 'bank_check',
    formatTag: 'BPI MC · Flagged',
    fileName: 'bpi_mc_mismatch_0007721903.txt',
    mimeType: 'text/plain',
    rawText: `BANK OF THE PHILIPPINE ISLANDS - MANAGER'S CHECK
Branch: Davao Bajada Corporate Branch
Check No.: 0007721903
Date: November 19, 2026
Issuer: LTS Supermarkets Inc. (NCCC)
Account No.: 9241-0038-11
PAY TO THE ORDER OF: Prime Choice Marketing Corporation
Amount: PHP 94,500.00
Amount in Words: Ninety-Five Thousand Four Hundred Pesos Only
Crossed Check - Account Payee Only
Memo: Partial settlement invoice #SI-88201
MICR: ⑈0007721903⑈ ⑆01004-0218⑆ 9241-0038-11⑈`,
  },
];

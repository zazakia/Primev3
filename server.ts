import express from 'express';
import dotenv from 'dotenv';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import { attachLiveVoiceWebSocket } from './liveVoiceBridge.ts';
import {
  analyzeEmailAttachmentWithGemini,
  EmailAttachmentApiError,
} from './server/emailAttachmentParser.ts';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = Number(process.env.PORT) || 3000;

// High limit for base64 images and PDFs
app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ extended: true, limit: '50mb' }));

// Health check endpoint
app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', time: new Date().toISOString() });
});

// Document scanning & OCR extraction endpoint using Gemini Vision
app.post('/api/scan-document', async (req, res) => {
  try {
    const { fileBase64, mimeType } = req.body;

    if (!fileBase64) {
      return res.status(400).json({
        error: 'Missing fileBase64 in request body.',
      });
    }

    const apiKey = process.env.GEMINI_API_KEY;
    const scanType = req.body.scanType || 'customer';

    if (!apiKey) {
      return res.status(503).json({
        error: 'GEMINI_API_KEY is not configured on the server. Live Gemini Vision OCR requires a valid API key.',
      });
    }

    // Parse and normalize base64 payload and MIME type
    let cleanMime = mimeType || 'image/jpeg';
    let base64Data = fileBase64;

    if (fileBase64.startsWith('data:')) {
      const commaIdx = fileBase64.indexOf(',');
      if (commaIdx !== -1) {
        const header = fileBase64.substring(0, commaIdx);
        const dataPayload = fileBase64.substring(commaIdx + 1);

        const mimeMatch = header.match(/^data:([^;,]+)/);
        if (mimeMatch && mimeMatch[1]) {
          cleanMime = mimeMatch[1].trim();
        }

        if (header.includes(';base64')) {
          base64Data = dataPayload.trim();
        } else {
          // If URL-encoded (e.g. svg text), decode and convert to standard base64
          try {
            const decoded = decodeURIComponent(dataPayload);
            base64Data = Buffer.from(decoded, 'utf-8').toString('base64');
          } catch {
            base64Data = Buffer.from(dataPayload, 'utf-8').toString('base64');
          }
        }
      }
    } else {
      base64Data = fileBase64.trim();
    }

    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });

    let promptText = '';
    let responseSchema: any = null;

    if (scanType === 'check') {
      promptText = `You are an expert banking intake, commercial check scanner, and financial OCR assistant.
Analyze this bank check (such as a Philippine bank check from Metropolitan Bank and Trust Company / Metrobank, BDO Unibank, Bank of the Philippine Islands / BPI, Landbank, Security Bank, etc.).
Extract all printed and handwritten details accurately.

Fields to extract:
- bankName: The official name of the bank issuing the check (e.g., "Metropolitan Bank and Trust Company (Metrobank)", "BDO Unibank, Inc.", "Bank of the Philippine Islands (BPI)").
- branch: Bank branch and location if printed or written (e.g., "Makati Head Office Branch", "Ortigas Center Branch").
- checkNumber: The unique check number (usually printed at top-right and encoded in the bottom MICR line, e.g. "0004928104").
- accountNumber: The drawer's checking account number.
- checkDate: The issue date written on the check (YYYY-MM-DD or standard formatted date).
- payee: The person or entity to whom the check is payable ("PAY TO THE ORDER OF").
- amount: The numeric sum of the check in numbers (number, e.g. 185450.00). If amount has commas or currency symbols like ₱ or PHP, parse to pure numeric value.
- amountInWords: The legal amount written out in English words (e.g., "One Hundred Eighty-Five Thousand Four Hundred Fifty Pesos Only").
- issuerName: The drawer, account holder title, company, or signatory issuing the check.
- remarks: Any memo, reference number, or notation written on the check.
- confidenceScore: An integer from 0 to 100 on OCR confidence and handwriting certainty.
- summary: A brief 1-sentence description of the processed bank check.

If any field is missing or illegible, provide a sensible empty string or 0 for amount. Do not hallucinate.`;

      responseSchema = {
        type: Type.OBJECT,
        properties: {
          bankName: { type: Type.STRING, description: 'Issuing bank name' },
          branch: { type: Type.STRING, description: 'Bank branch' },
          checkNumber: { type: Type.STRING, description: 'Check number' },
          accountNumber: { type: Type.STRING, description: 'Drawer account number' },
          checkDate: { type: Type.STRING, description: 'Date on check' },
          payee: { type: Type.STRING, description: 'Pay to the order of' },
          amount: { type: Type.NUMBER, description: 'Numeric amount' },
          amountInWords: { type: Type.STRING, description: 'Amount in words' },
          issuerName: { type: Type.STRING, description: 'Drawer or account title' },
          remarks: { type: Type.STRING, description: 'Memo or notes' },
          confidenceScore: { type: Type.INTEGER, description: 'Confidence score 0-100' },
          summary: { type: Type.STRING, description: 'Check summary' },
        },
        required: ['checkNumber', 'payee', 'amount'],
      };
    } else {
      promptText = `You are an expert customer record intake and OCR transcription assistant.
Analyze the provided document (which may be a handwritten intake sheet, identity card, driver license, passport, signed application form, membership slip, invoice, or receipt).
Transcribe and extract the customer's personal, contact, and identity data with highest fidelity.

Extract the following customer fields:
- fullName: Customer's complete first and last name.
- email: Valid email address if mentioned, or empty string.
- phone: Telephone/mobile number including area or country code if visible, or empty string.
- streetAddress: Physical street address or PO box.
- city: City or municipality name.
- stateOrProvince: State, province, or region.
- postalCode: Postal code / ZIP code.
- idType: Type of document or customer identity presented (e.g., "Driver's License", "Passport", "National ID", "Membership Card", "Registration Form").
- idNumber: The unique identification number, license number, or registration code.
- dateOfBirth: Date of birth in YYYY-MM-DD or standard readable format if present, else empty string.
- notes: Any special notes, customer preferences, emergency contact, or handwritten annotations present on the document.
- confidenceScore: An estimated integer from 0 to 100 reflecting the legibility and certainty of the extracted handwriting or text.
- summary: A brief 1-sentence description of the processed document.

If any field cannot be found or is completely illegible, provide an empty string for that field. Do not invent synthetic details.`;

      responseSchema = {
        type: Type.OBJECT,
        properties: {
          fullName: { type: Type.STRING, description: 'Full customer name' },
          email: { type: Type.STRING, description: 'Customer email' },
          phone: { type: Type.STRING, description: 'Customer phone number' },
          streetAddress: { type: Type.STRING, description: 'Street address' },
          city: { type: Type.STRING, description: 'City' },
          stateOrProvince: { type: Type.STRING, description: 'State or province' },
          postalCode: { type: Type.STRING, description: 'Postal or ZIP code' },
          idType: { type: Type.STRING, description: 'Type of ID document' },
          idNumber: { type: Type.STRING, description: 'ID number or code' },
          dateOfBirth: { type: Type.STRING, description: 'Date of birth' },
          notes: { type: Type.STRING, description: 'Handwritten remarks or notes' },
          confidenceScore: { type: Type.INTEGER, description: 'Confidence score 0-100' },
          summary: { type: Type.STRING, description: 'Document summary' },
        },
        required: ['fullName'],
      };
    }

    const partsContent = cleanMime.includes('svg')
      ? [
          {
            text: `Here is the SVG document source markup:\n\`\`\`xml\n${Buffer.from(base64Data, 'base64').toString('utf-8')}\n\`\`\`\n\n${promptText}`,
          },
        ]
      : [
          {
            inlineData: {
              mimeType: cleanMime,
              data: base64Data,
            },
          },
          {
            text: promptText,
          },
        ];

    const candidateModels = ['gemini-4-hydrogen', 'gemini-3.1-flash-lite'];
    let response: any = null;
    let lastErrorMessage = '';

    for (const modelName of candidateModels) {
      try {
        const timeoutPromise = new Promise((_, reject) =>
          setTimeout(() => reject(new Error('OCR request timeout after 25s')), 25000)
        );
        const callPromise = ai.models.generateContent({
          model: modelName,
          contents: {
            parts: partsContent,
          },
          config: {
            responseMimeType: 'application/json',
            responseSchema,
            ...(modelName === 'gemini-4-hydrogen'
              ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
              : {}),
          },
        });
        response = await Promise.race([callPromise, timeoutPromise]);
        if (response && response.text) {
          console.log(`Successfully processed document using ${modelName} (scanType=${scanType})`);
          break;
        }
      } catch (err: any) {
        lastErrorMessage = err instanceof Error ? err.message : String(err);
        console.warn(`OCR model ${modelName} failed:`, lastErrorMessage);
      }
    }

    if (!response || !response.text) {
      return res.status(502).json({
        error: lastErrorMessage || 'Gemini Vision OCR did not return a structured extraction.',
      });
    }

    let rawText = response.text.trim();
    if (rawText.startsWith('```')) {
      rawText = rawText.replace(/^```(?:json)?\n?/, '').replace(/\n?```$/, '').trim();
    }
    const customerData = JSON.parse(rawText);
    return res.json({
      success: true,
      data: customerData,
    });
  } catch (error: any) {
    const message = error instanceof Error ? error.message : 'Unexpected server error during document OCR.';
    console.error('OCR processing error:', message);
    return res.status(502).json({
      error: message,
    });
  }
});

// Multi-format Document Parsing Engine endpoint (Heterogeneous Client POs + Multi-Bank Checks)
app.post('/api/parse-document', async (req, res) => {
  try {
    const {
      mode = 'auto',
      fileBase64,
      mimeType,
      rawText,
      fileName = 'document',
      clientFormatHint = '',
    } = req.body || {};

    if (!fileBase64 && (!rawText || !String(rawText).trim())) {
      return res.status(400).json({
        error: 'Provide either fileBase64 (image/PDF/SVG) or rawText content to parse.',
      });
    }

    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      return res.status(503).json({
        error: 'GEMINI_API_KEY is not configured on the server. Multimodal AI document parsing requires a valid API key.',
      });
    }

    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });

    const partsContent: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [];

    if (fileBase64 && typeof fileBase64 === 'string') {
      let cleanMime = mimeType || 'image/jpeg';
      let base64Data = fileBase64;
      if (fileBase64.startsWith('data:')) {
        const commaIdx = fileBase64.indexOf(',');
        if (commaIdx !== -1) {
          const header = fileBase64.substring(0, commaIdx);
          const dataPayload = fileBase64.substring(commaIdx + 1);
          const mimeMatch = header.match(/^data:([^;,]+)/);
          if (mimeMatch && mimeMatch[1]) {
            cleanMime = mimeMatch[1].trim();
          }
          if (header.includes(';base64')) {
            base64Data = dataPayload.trim();
          } else {
            try {
              base64Data = Buffer.from(decodeURIComponent(dataPayload), 'utf-8').toString('base64');
            } catch {
              base64Data = Buffer.from(dataPayload, 'utf-8').toString('base64');
            }
          }
        }
      }

      if (cleanMime.includes('svg')) {
        partsContent.push({
          text: `Attached SVG Document (${fileName}):\n\`\`\`xml\n${Buffer.from(base64Data, 'base64').toString('utf-8')}\n\`\`\``,
        });
      } else {
        partsContent.push({
          inlineData: {
            mimeType: cleanMime,
            data: base64Data,
          },
        });
      }
    }

    if (rawText && typeof rawText === 'string' && rawText.trim()) {
      partsContent.push({
        text: `Raw Document Text (${fileName}):\n${rawText.slice(0, 40000)}`,
      });
    }

    const lowerRaw = typeof rawText === 'string' ? rawText.toLowerCase() : '';
    let effectiveMode = mode;
    if (effectiveMode === 'auto' && lowerRaw) {
      const looksCheck =
        /pay\s+to\s+the\s+order\s+of|micr\s*:|brstn|manager'?s\s*check|cashier'?s\s*check/i.test(
          lowerRaw
        );
      const looksPo =
        /purchase\s*order|p\.?\s*o\.?\s*(?:no|number|#)|ship\s*to|unit\s*price|unit\s*cost/i.test(
          lowerRaw
        );
      if (looksCheck && !looksPo) effectiveMode = 'bank_check';
      else if (looksPo && !looksCheck) effectiveMode = 'purchase_order';
    }

    const modeInstruction =
      effectiveMode === 'purchase_order'
        ? 'The document MUST be parsed as a Purchase Order ("purchase_order"). Populate EVERY field of purchaseOrder including clientCompany, poNumber, deliveryAddress, and ALL lineItems.'
        : effectiveMode === 'bank_check'
        ? 'The document MUST be parsed as a Bank Check ("bank_check"). Populate EVERY field of bankCheck including bankName, branch, brstnCode, checkNumber, accountNumber, checkDate, payee, amount, amountInWords, issuerName, and micrLine.'
        : 'Automatically classify whether this document is a Purchase Order ("purchase_order") or a Bank Check ("bank_check"), then populate the corresponding object thoroughly including all line items or check fields.';

    const hintInstruction = clientFormatHint
      ? `\nClient / Template Format Hint: ${String(clientFormatHint).slice(0, 500)}`
      : '';

    const promptText = `You are a precision enterprise document parsing engine for Prime Choice Marketing Corporation (Philippines).
${modeInstruction}${hintInstruction}

If documentType is "purchase_order":
- Handle ANY client Purchase Order format: retail chain tabular POs (SM, Puregold, Gaisano, NCCC, Robinsons), PDFs, scanned paper POs, email bodies, spreadsheet/CSV dumps, or B2B EDI forms.
- Extract: poNumber, clientCompany, clientName, clientEmail, clientPhone, clientTin, deliveryAddress, city, stateOrProvince, postalCode, orderDate (YYYY-MM-DD), requestedDeliveryDate (YYYY-MM-DD), paymentTerms, currency (default PHP), vatMode ("exclusive" | "inclusive" | "exempt"), statedSubtotal, statedTaxAmount, statedDiscountAmount, statedTotalAmount, notes, and EVERY line item (itemCode, description, quantity, uom, unitPrice, lineTotal).
- Never invent items or numbers not present in the document.

If documentType is "bank_check":
- Handle ANY bank check layout (Metrobank, BDO Unibank, BPI, Landbank, Security Bank, UnionBank, RCBC, PNB, Chinabank, EastWest, PSBank, AUB, Manager's Check, Cashier's Check, Personal Check, Post-Dated Check).
- Extract: bankName, branch, brstnCode (9-digit routing code if printed or in MICR line), checkType ("corporate_check" | "managers_check" | "cashiers_check" | "personal_check" | "government_check"), checkNumber, accountNumber, checkDate (YYYY-MM-DD), payee, amount (exact numeric figure written in courtesy box), amountInWords (exact verbatim legal words written on the check — do NOT auto-correct if it differs from the numeric figure!), currency (default PHP), issuerName, signatories, isCrossed (boolean — true if "A/C Payee Only" or diagonal crossing lines appear), micrLine (exact bottom MICR line string), remarks.
- Never fabricate details not visible in the document.`;

    partsContent.push({ text: promptText });

    const purchaseOrderSchema = {
      type: Type.OBJECT,
      properties: {
        poNumber: { type: Type.STRING },
        clientCompany: { type: Type.STRING },
        clientName: { type: Type.STRING },
        clientEmail: { type: Type.STRING },
        clientPhone: { type: Type.STRING },
        clientTin: { type: Type.STRING },
        deliveryAddress: { type: Type.STRING },
        city: { type: Type.STRING },
        stateOrProvince: { type: Type.STRING },
        postalCode: { type: Type.STRING },
        orderDate: { type: Type.STRING },
        requestedDeliveryDate: { type: Type.STRING },
        paymentTerms: { type: Type.STRING },
        currency: { type: Type.STRING },
        vatMode: { type: Type.STRING },
        statedSubtotal: { type: Type.NUMBER },
        statedTaxAmount: { type: Type.NUMBER },
        statedDiscountAmount: { type: Type.NUMBER },
        statedTotalAmount: { type: Type.NUMBER },
        notes: { type: Type.STRING },
        lineItems: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              itemCode: { type: Type.STRING },
              description: { type: Type.STRING },
              quantity: { type: Type.NUMBER },
              uom: { type: Type.STRING },
              unitPrice: { type: Type.NUMBER },
              lineTotal: { type: Type.NUMBER },
            },
            required: ['description', 'quantity', 'unitPrice'],
          },
        },
      },
      required: ['poNumber', 'clientCompany', 'lineItems'],
    };

    const bankCheckSchema = {
      type: Type.OBJECT,
      properties: {
        bankName: { type: Type.STRING },
        branch: { type: Type.STRING },
        brstnCode: { type: Type.STRING },
        checkType: { type: Type.STRING },
        checkNumber: { type: Type.STRING },
        accountNumber: { type: Type.STRING },
        checkDate: { type: Type.STRING },
        payee: { type: Type.STRING },
        amount: { type: Type.NUMBER },
        amountInWords: { type: Type.STRING },
        currency: { type: Type.STRING },
        issuerName: { type: Type.STRING },
        signatories: { type: Type.STRING },
        isCrossed: { type: Type.BOOLEAN },
        micrLine: { type: Type.STRING },
        remarks: { type: Type.STRING },
      },
      required: ['bankName', 'checkNumber', 'checkDate', 'payee', 'amount', 'amountInWords'],
    };

    const baseProperties: Record<string, any> = {
      documentType: {
        type: Type.STRING,
        description: 'Must be either "purchase_order" or "bank_check"',
      },
      detectedFormatLabel: {
        type: Type.STRING,
        description: 'Human-readable detected template/format name (e.g. "SM Retail Tabular PO", "BDO Corporate Check")',
      },
      confidenceScore: {
        type: Type.INTEGER,
        description: 'Overall extraction confidence score from 0 to 100',
      },
      summary: {
        type: Type.STRING,
        description: 'Brief 1-sentence summary of the parsed document',
      },
    };

    const requiredRoot = ['documentType', 'detectedFormatLabel', 'confidenceScore', 'summary'];
    if (effectiveMode === 'purchase_order') {
      baseProperties.purchaseOrder = purchaseOrderSchema;
      requiredRoot.push('purchaseOrder');
    } else if (effectiveMode === 'bank_check') {
      baseProperties.bankCheck = bankCheckSchema;
      requiredRoot.push('bankCheck');
    } else {
      baseProperties.purchaseOrder = purchaseOrderSchema;
      baseProperties.bankCheck = bankCheckSchema;
    }

    const responseSchema = {
      type: Type.OBJECT,
      properties: baseProperties,
      required: requiredRoot,
    };

    const candidateModels = ['gemini-3.1-flash-lite', 'gemini-4-hydrogen'];
    let response: any = null;
    let modelUsed = '';
    let lastErrorMessage = '';

    for (const modelName of candidateModels) {
      try {
        const timeoutMs = modelName === 'gemini-3.1-flash-lite' ? 18000 : 25000;
        const timeoutPromise = new Promise((_, reject) =>
          setTimeout(() => reject(new Error(`Document parsing timeout after ${timeoutMs / 1000}s`)), timeoutMs)
        );
        const callPromise = ai.models.generateContent({
          model: modelName,
          contents: {
            parts: partsContent,
          },
          config: {
            responseMimeType: 'application/json',
            responseSchema,
            ...(modelName === 'gemini-4-hydrogen'
              ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
              : {}),
          },
        });
        response = await Promise.race([callPromise, timeoutPromise]);
        if (response && response.text) {
          modelUsed = modelName;
          break;
        }
      } catch (err: any) {
        lastErrorMessage = err instanceof Error ? err.message : String(err);
        console.warn(`Document parser model ${modelName} failed:`, lastErrorMessage);
      }
    }

    if (!response || !response.text) {
      return res.status(502).json({
        error: lastErrorMessage || 'Gemini document parser did not return a structured payload.',
      });
    }

    let cleanedJson = response.text.trim();
    if (cleanedJson.startsWith('```')) {
      cleanedJson = cleanedJson.replace(/^```(?:json)?\n?/, '').replace(/\n?```$/, '').trim();
    }
    const parsedPayload = JSON.parse(cleanedJson);

    return res.json({
      success: true,
      modelUsed,
      result: parsedPayload,
    });
  } catch (error: any) {
    const message =
      error instanceof Error ? error.message : 'Unexpected server error while parsing document.';
    console.error('Document parsing engine error:', message);
    return res.status(502).json({
      error: message,
    });
  }
});

// Email attachment PO classification & extraction endpoint (Images, PDF, Excel, CSV, Word, JSON/XML, Text)
app.post('/api/parse-email-po', async (req, res) => {
  try {
    const { emailSubject, emailFrom, emailBody, attachment } = req.body || {};

    if (!attachment?.base64Data && (!emailBody || !String(emailBody).trim())) {
      return res.status(400).json({
        error: 'Provide either an email attachment (fileName + base64Data) or emailBody text to analyze.',
      });
    }

    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      return res.status(503).json({
        error: 'GEMINI_API_KEY is not configured on the server. Live email attachment PO extraction requires a valid API key.',
      });
    }

    const result = await analyzeEmailAttachmentWithGemini(
      {
        emailSubject,
        emailFrom,
        emailBody,
        attachment,
      },
      apiKey
    );

    return res.json({
      success: true,
      result,
    });
  } catch (error: unknown) {
    if (error instanceof EmailAttachmentApiError) {
      return res.status(error.statusCode).json({
        error: error.message,
        quotaExceeded: error.quotaExceeded,
      });
    }
    const message =
      error instanceof Error ? error.message : 'Unexpected server error while analyzing email attachment.';
    console.error('Email PO attachment analysis error:', message);
    return res.status(502).json({
      error: message,
    });
  }
});

// Serve frontend: Vite middlewares in dev, static files in production
async function startServer() {
  const httpServer = http.createServer(app);
  attachLiveVoiceWebSocket(httpServer);

  if (process.env.NODE_ENV !== 'production') {
    const { createServer } = await import('vite');
    const hmrDisabled = process.env.DISABLE_HMR === 'true';
    const vite = await createServer({
      server: {
        middlewareMode: true,
        hmr: !hmrDisabled,
        ws: hmrDisabled ? false : { server: httpServer, path: '/__vite_hmr' },
      },
      plugins: hmrDisabled
        ? [
            {
              name: 'disable-hmr-websocket-client',
              enforce: 'post',
              transform(code, id) {
                if (
                  id.includes('vite/dist/client/client.mjs') ||
                  id.endsWith('/@vite/client')
                ) {
                  const patched = code.replace(
                    /const transport = normalizeModuleRunnerTransport\(\(\(\) => \{[\s\S]*?\}\)\(\)\);/,
                    'const transport = normalizeModuleRunnerTransport({ async connect() {}, async disconnect() {}, send() {} });'
                  );
                  return {
                    code: patched,
                    map: null,
                  };
                }
              },
            },
          ]
        : [],
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(path.resolve(__dirname, 'dist')));
    app.get('*', (req, res) => {
      res.sendFile(path.resolve(__dirname, 'dist', 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${PORT}`);
  });

  const shutdown = (signal: string) => {
    console.log(`Received ${signal}, shutting down HTTP server cleanly...`);
    httpServer.close(() => {
      process.exit(0);
    });
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

startServer();

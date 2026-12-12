/**
 * POST /api/parse-document
 * Cloudflare Pages Function — replaces Express app.post('/api/parse-document')
 *
 * Required secret (Cloudflare dashboard → Settings → Environment Variables):
 *   GEMINI_API_KEY
 */
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';

interface Env {
  GEMINI_API_KEY: string;
}

export const onRequestPost: PagesFunction<Env> = async ({ request, env }) => {
  let body: Record<string, unknown>;
  try {
    body = await request.json() as Record<string, unknown>;
  } catch {
    return Response.json({ error: 'Invalid JSON body.' }, { status: 400 });
  }

  const {
    mode = 'auto',
    fileBase64,
    mimeType,
    rawText,
    fileName = 'document',
    clientFormatHint = '',
  } = body as {
    mode?: string;
    fileBase64?: string;
    mimeType?: string;
    rawText?: string;
    fileName?: string;
    clientFormatHint?: string;
  };

  if (!fileBase64 && (!rawText || !String(rawText).trim())) {
    return Response.json(
      { error: 'Provide either fileBase64 (image/PDF/SVG) or rawText content to parse.' },
      { status: 400 }
    );
  }

  const apiKey = env.GEMINI_API_KEY;
  if (!apiKey) {
    return Response.json(
      { error: 'GEMINI_API_KEY is not configured on the server. Multimodal AI document parsing requires a valid API key.' },
      { status: 503 }
    );
  }

  const ai = new GoogleGenAI({ apiKey, httpOptions: { headers: { 'User-Agent': 'aistudio-build' } } });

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
        if (mimeMatch?.[1]) cleanMime = mimeMatch[1].trim();
        base64Data = header.includes(';base64') ? dataPayload.trim() : btoa(decodeURIComponent(dataPayload));
      }
    }
    if (cleanMime.includes('svg')) {
      partsContent.push({ text: `Attached SVG (${fileName}):\n\`\`\`xml\n${atob(base64Data)}\n\`\`\`` });
    } else {
      partsContent.push({ inlineData: { mimeType: cleanMime, data: base64Data } });
    }
  }

  if (rawText && typeof rawText === 'string' && rawText.trim()) {
    partsContent.push({ text: `Raw Document Text (${fileName}):\n${rawText.slice(0, 40000)}` });
  }

  const lowerRaw = typeof rawText === 'string' ? rawText.toLowerCase() : '';
  let effectiveMode = mode;
  if (effectiveMode === 'auto' && lowerRaw) {
    const looksCheck = /pay\s+to\s+the\s+order\s+of|micr\s*:|brstn|manager'?s\s*check|cashier'?s\s*check/i.test(lowerRaw);
    const looksPo = /purchase\s*order|p\.?\s*o\.?\s*(?:no|number|#)|ship\s*to|unit\s*price|unit\s*cost/i.test(lowerRaw);
    if (looksCheck && !looksPo) effectiveMode = 'bank_check';
    else if (looksPo && !looksCheck) effectiveMode = 'purchase_order';
  }

  const modeInstruction =
    effectiveMode === 'purchase_order'
      ? 'The document MUST be parsed as a Purchase Order ("purchase_order"). Populate EVERY field.'
      : effectiveMode === 'bank_check'
      ? 'The document MUST be parsed as a Bank Check ("bank_check"). Populate EVERY field.'
      : 'Automatically classify as "purchase_order" or "bank_check", then populate the corresponding object.';

  const hintInstruction = clientFormatHint ? `\nClient Format Hint: ${String(clientFormatHint).slice(0, 500)}` : '';

  partsContent.push({
    text: `You are a precision enterprise document parsing engine for Prime Choice Marketing Corporation (Philippines).
${modeInstruction}${hintInstruction}

If purchase_order: extract poNumber, clientCompany, clientName, clientEmail, clientPhone, clientTin,
deliveryAddress, city, stateOrProvince, postalCode, orderDate (YYYY-MM-DD), requestedDeliveryDate,
paymentTerms, currency (default PHP), vatMode, statedSubtotal, statedTaxAmount, statedDiscountAmount,
statedTotalAmount, notes, and ALL lineItems (itemCode, description, quantity, uom, unitPrice, lineTotal).

If bank_check: extract bankName, branch, brstnCode, checkType, checkNumber, accountNumber,
checkDate (YYYY-MM-DD), payee, amount, amountInWords, currency, issuerName, signatories,
isCrossed (boolean), micrLine, remarks.`,
  });

  const purchaseOrderSchema = {
    type: Type.OBJECT,
    properties: {
      poNumber: { type: Type.STRING }, clientCompany: { type: Type.STRING },
      clientName: { type: Type.STRING }, clientEmail: { type: Type.STRING },
      clientPhone: { type: Type.STRING }, clientTin: { type: Type.STRING },
      deliveryAddress: { type: Type.STRING }, city: { type: Type.STRING },
      stateOrProvince: { type: Type.STRING }, postalCode: { type: Type.STRING },
      orderDate: { type: Type.STRING }, requestedDeliveryDate: { type: Type.STRING },
      paymentTerms: { type: Type.STRING }, currency: { type: Type.STRING },
      vatMode: { type: Type.STRING }, statedSubtotal: { type: Type.NUMBER },
      statedTaxAmount: { type: Type.NUMBER }, statedDiscountAmount: { type: Type.NUMBER },
      statedTotalAmount: { type: Type.NUMBER }, notes: { type: Type.STRING },
      lineItems: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            itemCode: { type: Type.STRING }, description: { type: Type.STRING },
            quantity: { type: Type.NUMBER }, uom: { type: Type.STRING },
            unitPrice: { type: Type.NUMBER }, lineTotal: { type: Type.NUMBER },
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
      bankName: { type: Type.STRING }, branch: { type: Type.STRING },
      brstnCode: { type: Type.STRING }, checkType: { type: Type.STRING },
      checkNumber: { type: Type.STRING }, accountNumber: { type: Type.STRING },
      checkDate: { type: Type.STRING }, payee: { type: Type.STRING },
      amount: { type: Type.NUMBER }, amountInWords: { type: Type.STRING },
      currency: { type: Type.STRING }, issuerName: { type: Type.STRING },
      signatories: { type: Type.STRING }, isCrossed: { type: Type.BOOLEAN },
      micrLine: { type: Type.STRING }, remarks: { type: Type.STRING },
    },
    required: ['bankName', 'checkNumber', 'checkDate', 'payee', 'amount', 'amountInWords'],
  };

  const baseProperties: Record<string, unknown> = {
    documentType: { type: Type.STRING, description: '"purchase_order" or "bank_check"' },
    detectedFormatLabel: { type: Type.STRING },
    confidenceScore: { type: Type.INTEGER },
    summary: { type: Type.STRING },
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

  const responseSchema = { type: Type.OBJECT, properties: baseProperties, required: requiredRoot };
  const candidateModels = ['gemini-3.1-flash-lite', 'gemini-4-hydrogen'];
  let responseText = '';
  let modelUsed = '';
  let lastError = '';

  for (const modelName of candidateModels) {
    try {
      const timeoutMs = modelName === 'gemini-3.1-flash-lite' ? 18000 : 25000;
      const result = await Promise.race([
        ai.models.generateContent({
          model: modelName,
          contents: { parts: partsContent },
          config: {
            responseMimeType: 'application/json',
            responseSchema,
            ...(modelName === 'gemini-4-hydrogen'
              ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
              : {}),
          },
        }),
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error(`Document parsing timeout after ${timeoutMs / 1000}s`)), timeoutMs)
        ),
      ]);
      if (result && (result as { text?: string }).text) {
        responseText = (result as { text: string }).text.trim();
        modelUsed = modelName;
        break;
      }
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
    }
  }

  if (!responseText) {
    return Response.json(
      { error: lastError || 'Gemini document parser did not return a structured payload.' },
      { status: 502 }
    );
  }

  if (responseText.startsWith('```')) {
    responseText = responseText.replace(/^```(?:json)?\n?/, '').replace(/\n?```$/, '').trim();
  }

  try {
    return Response.json({ success: true, modelUsed, result: JSON.parse(responseText) });
  } catch {
    return Response.json({ error: 'Failed to parse Gemini response as JSON.' }, { status: 502 });
  }
};

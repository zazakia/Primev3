/**
 * POST /api/parse-document
 * Cloudflare Pages Function — Multi-LLM AI Gateway document parser
 */
import { AiGatewayError, generateJson } from '../../server/ai/gateway';
import { JsonSchema } from '../../server/ai/schema';

export const onRequestPost: PagesFunction<Record<string, string | undefined>> = async ({ request, env }) => {
  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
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
    preferredChain,
  } = body as {
    mode?: string;
    fileBase64?: string;
    mimeType?: string;
    rawText?: string;
    fileName?: string;
    clientFormatHint?: string;
    preferredChain?: string;
  };

  if (!fileBase64 && (!rawText || !String(rawText).trim())) {
    return Response.json(
      { error: 'Provide either fileBase64 (image/PDF/SVG) or rawText content to parse.' },
      { status: 400 }
    );
  }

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

  const purchaseOrderSchema: JsonSchema = {
    type: 'object',
    properties: {
      poNumber: { type: 'string' }, clientCompany: { type: 'string' },
      clientName: { type: 'string' }, clientEmail: { type: 'string' },
      clientPhone: { type: 'string' }, clientTin: { type: 'string' },
      deliveryAddress: { type: 'string' }, city: { type: 'string' },
      stateOrProvince: { type: 'string' }, postalCode: { type: 'string' },
      orderDate: { type: 'string' }, requestedDeliveryDate: { type: 'string' },
      paymentTerms: { type: 'string' }, currency: { type: 'string' },
      vatMode: { type: 'string' }, statedSubtotal: { type: 'number' },
      statedTaxAmount: { type: 'number' }, statedDiscountAmount: { type: 'number' },
      statedTotalAmount: { type: 'number' }, notes: { type: 'string' },
      lineItems: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            itemCode: { type: 'string' }, description: { type: 'string' },
            quantity: { type: 'number' }, uom: { type: 'string' },
            unitPrice: { type: 'number' }, lineTotal: { type: 'number' },
          },
          required: ['description', 'quantity', 'unitPrice'],
        },
      },
    },
    required: ['poNumber', 'clientCompany', 'lineItems'],
  };

  const bankCheckSchema: JsonSchema = {
    type: 'object',
    properties: {
      bankName: { type: 'string' }, branch: { type: 'string' },
      brstnCode: { type: 'string' }, checkType: { type: 'string' },
      checkNumber: { type: 'string' }, accountNumber: { type: 'string' },
      checkDate: { type: 'string' }, payee: { type: 'string' },
      amount: { type: 'number' }, amountInWords: { type: 'string' },
      currency: { type: 'string' }, issuerName: { type: 'string' },
      signatories: { type: 'string' }, isCrossed: { type: 'boolean' },
      micrLine: { type: 'string' }, remarks: { type: 'string' },
    },
    required: ['bankName', 'checkNumber', 'checkDate', 'payee', 'amount', 'amountInWords'],
  };

  const baseProperties: Record<string, JsonSchema> = {
    documentType: { type: 'string', description: '"purchase_order" or "bank_check"' },
    detectedFormatLabel: { type: 'string' },
    confidenceScore: { type: 'integer' },
    summary: { type: 'string' },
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

  const responseSchema: JsonSchema = { type: 'object', properties: baseProperties, required: requiredRoot };

  try {
    const gatewayResult = await generateJson({
      task: 'parse_document',
      parts: partsContent,
      schema: responseSchema,
      env,
      preferredChain,
    });
    return Response.json({
      success: true,
      providerId: gatewayResult.providerId,
      modelUsed: gatewayResult.modelUsed,
      usage: gatewayResult.usage,
      latencyMs: gatewayResult.latencyMs,
      result: gatewayResult.json,
    });
  } catch (err: unknown) {
    if (err instanceof AiGatewayError) {
      return Response.json({ error: err.message }, { status: err.statusCode });
    }
    const msg = err instanceof Error ? err.message : 'Unexpected server error while parsing document.';
    return Response.json({ error: msg }, { status: 502 });
  }
};

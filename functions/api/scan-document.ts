/**
 * POST /api/scan-document
 * Cloudflare Pages Function — Multi-LLM AI Gateway document & check OCR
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

  const { fileBase64, mimeType, scanType = 'customer', preferredChain } = body as {
    fileBase64?: string;
    mimeType?: string;
    scanType?: string;
    preferredChain?: string;
  };

  if (!fileBase64) {
    return Response.json({ error: 'Missing fileBase64 in request body.' }, { status: 400 });
  }

  let cleanMime = mimeType || 'image/jpeg';
  let base64Data = fileBase64;

  if (fileBase64.startsWith('data:')) {
    const commaIdx = fileBase64.indexOf(',');
    if (commaIdx !== -1) {
      const header = fileBase64.substring(0, commaIdx);
      const dataPayload = fileBase64.substring(commaIdx + 1);
      const mimeMatch = header.match(/^data:([^;,]+)/);
      if (mimeMatch?.[1]) cleanMime = mimeMatch[1].trim();
      if (header.includes(';base64')) {
        base64Data = dataPayload.trim();
      } else {
        try {
          base64Data = btoa(decodeURIComponent(dataPayload));
        } catch {
          base64Data = btoa(dataPayload);
        }
      }
    }
  } else {
    base64Data = fileBase64.trim();
  }

  let promptText = '';
  let responseSchema: JsonSchema;

  if (scanType === 'check') {
    promptText = `You are an expert banking intake and commercial check scanner OCR assistant.
Analyze this Philippine bank check and extract all printed and handwritten details.
Fields: bankName, branch, checkNumber, accountNumber, checkDate (YYYY-MM-DD), payee, amount (number),
amountInWords, issuerName, remarks, confidenceScore (0-100), summary.
If any field is missing or illegible provide an empty string or 0. Do not hallucinate.`;
    responseSchema = {
      type: 'object',
      properties: {
        bankName: { type: 'string' },
        branch: { type: 'string' },
        checkNumber: { type: 'string' },
        accountNumber: { type: 'string' },
        checkDate: { type: 'string' },
        payee: { type: 'string' },
        amount: { type: 'number' },
        amountInWords: { type: 'string' },
        issuerName: { type: 'string' },
        remarks: { type: 'string' },
        confidenceScore: { type: 'integer' },
        summary: { type: 'string' },
      },
      required: ['checkNumber', 'payee', 'amount'],
    };
  } else {
    promptText = `You are an expert customer record intake and OCR transcription assistant.
Analyze the provided document and extract customer data.
Fields: fullName, email, phone, streetAddress, city, stateOrProvince, postalCode, idType, idNumber,
dateOfBirth (YYYY-MM-DD), notes, confidenceScore (0-100), summary.
If any field cannot be found provide an empty string. Do not invent details.`;
    responseSchema = {
      type: 'object',
      properties: {
        fullName: { type: 'string' },
        email: { type: 'string' },
        phone: { type: 'string' },
        streetAddress: { type: 'string' },
        city: { type: 'string' },
        stateOrProvince: { type: 'string' },
        postalCode: { type: 'string' },
        idType: { type: 'string' },
        idNumber: { type: 'string' },
        dateOfBirth: { type: 'string' },
        notes: { type: 'string' },
        confidenceScore: { type: 'integer' },
        summary: { type: 'string' },
      },
      required: ['fullName'],
    };
  }

  const partsContent = cleanMime.includes('svg')
    ? [{ text: `SVG document:\n\`\`\`xml\n${atob(base64Data)}\n\`\`\`\n\n${promptText}` }]
    : [{ inlineData: { mimeType: cleanMime, data: base64Data } }, { text: promptText }];

  try {
    const gatewayResult = await generateJson({
      task: scanType === 'check' ? 'scan_check' : 'scan_customer',
      parts: partsContent,
      schema: responseSchema,
      env,
      preferredChain,
    });
    return Response.json({
      success: true,
      data: gatewayResult.json,
      providerId: gatewayResult.providerId,
      modelUsed: gatewayResult.modelUsed,
      usage: gatewayResult.usage,
      latencyMs: gatewayResult.latencyMs,
    });
  } catch (err: unknown) {
    if (err instanceof AiGatewayError) {
      return Response.json({ error: err.message }, { status: err.statusCode });
    }
    const msg = err instanceof Error ? err.message : 'Unexpected server error during document OCR.';
    return Response.json({ error: msg }, { status: 502 });
  }
};

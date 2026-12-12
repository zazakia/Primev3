/**
 * POST /api/scan-document
 * Cloudflare Pages Function — replaces Express app.post('/api/scan-document')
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

  const { fileBase64, mimeType, scanType = 'customer' } = body as {
    fileBase64?: string;
    mimeType?: string;
    scanType?: string;
  };

  if (!fileBase64) {
    return Response.json({ error: 'Missing fileBase64 in request body.' }, { status: 400 });
  }

  const apiKey = env.GEMINI_API_KEY;
  if (!apiKey) {
    return Response.json(
      { error: 'GEMINI_API_KEY is not configured on the server. Live Gemini Vision OCR requires a valid API key.' },
      { status: 503 }
    );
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

  const ai = new GoogleGenAI({ apiKey, httpOptions: { headers: { 'User-Agent': 'aistudio-build' } } });

  let promptText = '';
  let responseSchema: unknown;

  if (scanType === 'check') {
    promptText = `You are an expert banking intake and commercial check scanner OCR assistant.
Analyze this Philippine bank check and extract all printed and handwritten details.
Fields: bankName, branch, checkNumber, accountNumber, checkDate (YYYY-MM-DD), payee, amount (number),
amountInWords, issuerName, remarks, confidenceScore (0-100), summary.
If any field is missing or illegible provide an empty string or 0. Do not hallucinate.`;
    responseSchema = {
      type: Type.OBJECT,
      properties: {
        bankName: { type: Type.STRING },
        branch: { type: Type.STRING },
        checkNumber: { type: Type.STRING },
        accountNumber: { type: Type.STRING },
        checkDate: { type: Type.STRING },
        payee: { type: Type.STRING },
        amount: { type: Type.NUMBER },
        amountInWords: { type: Type.STRING },
        issuerName: { type: Type.STRING },
        remarks: { type: Type.STRING },
        confidenceScore: { type: Type.INTEGER },
        summary: { type: Type.STRING },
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
      type: Type.OBJECT,
      properties: {
        fullName: { type: Type.STRING },
        email: { type: Type.STRING },
        phone: { type: Type.STRING },
        streetAddress: { type: Type.STRING },
        city: { type: Type.STRING },
        stateOrProvince: { type: Type.STRING },
        postalCode: { type: Type.STRING },
        idType: { type: Type.STRING },
        idNumber: { type: Type.STRING },
        dateOfBirth: { type: Type.STRING },
        notes: { type: Type.STRING },
        confidenceScore: { type: Type.INTEGER },
        summary: { type: Type.STRING },
      },
      required: ['fullName'],
    };
  }

  const partsContent = cleanMime.includes('svg')
    ? [{ text: `SVG document:\n\`\`\`xml\n${atob(base64Data)}\n\`\`\`\n\n${promptText}` }]
    : [{ inlineData: { mimeType: cleanMime, data: base64Data } }, { text: promptText }];

  const candidateModels = ['gemini-4-hydrogen', 'gemini-3.1-flash-lite'];
  let responseText = '';
  let lastError = '';

  for (const modelName of candidateModels) {
    try {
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
        new Promise<never>((_, reject) => setTimeout(() => reject(new Error('OCR timeout after 25s')), 25000)),
      ]);
      if (result && (result as { text?: string }).text) {
        responseText = (result as { text: string }).text.trim();
        break;
      }
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
    }
  }

  if (!responseText) {
    return Response.json({ error: lastError || 'Gemini Vision OCR did not return a structured extraction.' }, { status: 502 });
  }

  if (responseText.startsWith('```')) {
    responseText = responseText.replace(/^```(?:json)?\n?/, '').replace(/\n?```$/, '').trim();
  }

  try {
    return Response.json({ success: true, data: JSON.parse(responseText) });
  } catch {
    return Response.json({ error: 'Failed to parse Gemini response as JSON.' }, { status: 502 });
  }
};

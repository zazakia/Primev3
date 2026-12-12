/**
 * POST /api/parse-email-po
 * Cloudflare Pages Function — replaces Express app.post('/api/parse-email-po')
 *
 * Required secret (Cloudflare dashboard → Settings → Environment Variables):
 *   GEMINI_API_KEY
 *
 * Note: This function imports from server/emailAttachmentParser.ts. That module uses
 * Node.js crypto, xlsx, and mammoth which are compatible with Cloudflare Workers via
 * the nodejs_compat compatibility flag set in wrangler.toml.
 */
import {
  analyzeEmailAttachmentWithGemini,
  EmailAttachmentApiError,
} from '../../server/emailAttachmentParser';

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

  const { emailSubject, emailFrom, emailBody, attachment } = body as {
    emailSubject?: string;
    emailFrom?: string;
    emailBody?: string;
    attachment?: { fileName: string; mimeType?: string; base64Data: string };
  };

  if (!attachment?.base64Data && (!emailBody || !String(emailBody).trim())) {
    return Response.json(
      { error: 'Provide either an email attachment (fileName + base64Data) or emailBody text to analyze.' },
      { status: 400 }
    );
  }

  const apiKey = env.GEMINI_API_KEY;
  if (!apiKey) {
    return Response.json(
      { error: 'GEMINI_API_KEY is not configured on the server. Live email attachment PO extraction requires a valid API key.' },
      { status: 503 }
    );
  }

  try {
    const result = await analyzeEmailAttachmentWithGemini(
      { emailSubject, emailFrom, emailBody, attachment },
      apiKey
    );
    return Response.json({ success: true, result });
  } catch (error: unknown) {
    if (error instanceof EmailAttachmentApiError) {
      return Response.json(
        { error: error.message, quotaExceeded: error.quotaExceeded },
        { status: error.statusCode }
      );
    }
    const message = error instanceof Error ? error.message : 'Unexpected server error while analyzing email attachment.';
    return Response.json({ error: message }, { status: 502 });
  }
};

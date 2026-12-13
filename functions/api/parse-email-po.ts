/**
 * POST /api/parse-email-po
 * Cloudflare Pages Function — replaces Express app.post('/api/parse-email-po')
 */
import {
  analyzeEmailAttachmentWithGemini,
  EmailAttachmentApiError,
} from '../../server/emailAttachmentParser';

export const onRequestPost: PagesFunction<Record<string, string | undefined>> = async ({ request, env }) => {
  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return Response.json({ error: 'Invalid JSON body.' }, { status: 400 });
  }

  const { emailSubject, emailFrom, emailBody, attachment, preferredChain } = body as {
    emailSubject?: string;
    emailFrom?: string;
    emailBody?: string;
    preferredChain?: string;
    attachment?: { fileName: string; mimeType?: string; base64Data: string };
  };

  if (!attachment?.base64Data && (!emailBody || !String(emailBody).trim())) {
    return Response.json(
      { error: 'Provide either an email attachment (fileName + base64Data) or emailBody text to analyze.' },
      { status: 400 }
    );
  }

  try {
    const result = await analyzeEmailAttachmentWithGemini(
      { emailSubject, emailFrom, emailBody, attachment, preferredChain, env },
      env.GEMINI_API_KEY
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

/**
 * GET /api/ai/providers
 * Cloudflare Pages Function — returns configured provider availability & model catalog (no secrets).
 */
import { AI_MODEL_CATALOG } from '../../server/ai/pricing';
import { listProviderStatus } from '../../server/ai/providers';

export const onRequestGet: PagesFunction<Record<string, string | undefined>> = async ({ env }) => {
  return Response.json({
    providers: listProviderStatus(env),
    catalog: AI_MODEL_CATALOG,
  });
};

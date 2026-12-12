/**
 * GET /api/health
 * Cloudflare Pages Function — replaces Express app.get('/api/health')
 */
export const onRequestGet: PagesFunction = () => {
  return Response.json({ status: 'ok', time: new Date().toISOString() });
};

import type { Env } from '../../lib/env';
import { drain, markAll, setup, status } from '../../lib/notion';

// GET  /api/notion/status            → mirror state + counts + recent failures
// POST /api/notion/setup {pageUrl}   → create the database under the page, queue all logged trades
// POST /api/notion/drain             → send up to 20 queued trades now (client-triggered retry)
// POST /api/notion/resync            → re-queue everything ("Resync all"), then drain
// The real work is in lib/notion.ts. A 502 here means Notion refused the call; its message is passed through.
const fail = (e: unknown, code = 400) => Response.json({ error: (e as Error).message }, { status: code });

export const onRequestGet: PagesFunction<Env> = async ({ env, params }) =>
  params.action === 'status' ? Response.json(await status(env)) : new Response('not found', { status: 404 });

export const onRequestPost: PagesFunction<Env> = async ({ request, env, params }) => {
  if (!env.NOTION_TOKEN) return fail(new Error('NOTION_TOKEN is not set in Cloudflare (Pages → Settings → Variables and Secrets).'), 409);
  try {
    if (params.action === 'setup') {
      const { pageUrl } = (await request.json()) as { pageUrl?: unknown };
      if (typeof pageUrl !== 'string' || pageUrl.length > 500) return fail(new Error('pageUrl required'));
      await setup(env, pageUrl);
    } else if (params.action === 'resync') await markAll(env);
    else if (params.action !== 'drain') return new Response('not found', { status: 404 });
    await drain(env, 20);
    return Response.json(await status(env));
  } catch (e) {
    return fail(e, 502);
  }
};

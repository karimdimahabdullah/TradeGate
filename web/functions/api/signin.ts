// GET /api/signin?to=/overlay: "Sign in again". /api/* skips the offline app copy, so Cloudflare Access shows its
// login; once signed in (the middleware has checked you) this sends you back to the page you were on.
import { sameSitePath } from '../lib/access';

export const onRequestGet: PagesFunction = async ({ request }) =>
  new Response(null, { status: 302, headers: { Location: sameSitePath(new URL(request.url).searchParams.get('to')) } });

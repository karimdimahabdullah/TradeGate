// tradegate.isroot.in can't sit behind Cloudflare Access (not a Cloudflare zone), so it only forwards
// to the Access-protected pages.dev address. 302, not 301, so browsers don't cache it forever.
const SHORTCUT = 'tradegate.isroot.in';
const HOME = 'tradegate-7bv.pages.dev';

export const onRequest: PagesFunction = (ctx) => {
  const url = new URL(ctx.request.url);
  if (url.hostname !== SHORTCUT) return ctx.next();
  url.protocol = 'https:';
  url.hostname = HOME;
  url.port = '';
  return Response.redirect(url.toString(), 302);
};

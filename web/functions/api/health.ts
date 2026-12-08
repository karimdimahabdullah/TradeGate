// GET /api/health: a quick "is the API up and am I logged in" check. Still behind _middleware, so a 401 means auth, not downtime.
export const onRequestGet: PagesFunction = async () => Response.json({ ok: true, time: new Date().toISOString() });

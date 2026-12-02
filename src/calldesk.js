/**
 * Your call diary in /admin.html (Bearer ADMIN_KEY): the calls booked in taal's own booking app, the hours people can
 * book and your days off. It reaches the booking app through the CALL_DESK service binding (its CallDesk entrypoint),
 * which can't be reached from the internet.
 *
 * GET    /api/admin/calls              calls from two weeks ago on, hours and days off
 * POST   /api/admin/calls/hours        { hours: [{ weekday, start, end }] }   weekday 0 is Sunday
 * POST   /api/admin/calls/off          { from, to, note }                     dates YYYY-MM-DD, both included
 * DELETE /api/admin/calls/off/<id>
 * POST   /api/admin/calls/<id>/cancel  the person is emailed
 * GET    /api/admin/insight?slugs=a,b  how people used the demos they built, as counts (the BOOKING binding's DemoBuilder)
 */
const SLUG = 'taal';

export async function callDesk(request, env, url) {
  const p = url.pathname;
  if (!p.startsWith('/api/admin/calls') && p !== '/api/admin/insight') return null;
  if (!admin(request, env)) return json({ error: 'Not signed in' }, 401);
  if (p === '/api/admin/insight') {
    const slugs = (url.searchParams.get('slugs') || '').split(',').map((x) => x.trim()).filter((x) => /^[a-z0-9-]{3,60}$/.test(x)).slice(0, 100);
    if (!slugs.length || !env.BOOKING || typeof env.BOOKING.insight !== 'function') return json({ demos: [] });
    try { return json({ demos: await env.BOOKING.insight(slugs) }); } catch { return json({ demos: [] }); }
  }
  if (!env.CALL_DESK) return json({ error: 'The call diary is not connected here.' }, 503);
  const body = async () => request.json().catch(() => ({}));
  try {
    let m;
    if (p === '/api/admin/calls' && request.method === 'GET') return json(await env.CALL_DESK.overview(SLUG));
    if (p === '/api/admin/calls/hours' && request.method === 'POST') return json(await env.CALL_DESK.setHours(SLUG, (await body()).hours));
    if (p === '/api/admin/calls/off' && request.method === 'POST') { const b = await body(); return json(await env.CALL_DESK.addTimeOff(SLUG, String(b.from || ''), String(b.to || b.from || ''), String(b.note || ''))); }
    if ((m = p.match(/^\/api\/admin\/calls\/off\/([\w-]+)$/)) && request.method === 'DELETE') return json(await env.CALL_DESK.removeTimeOff(SLUG, m[1]));
    if ((m = p.match(/^\/api\/admin\/calls\/([\w-]+)\/cancel$/)) && request.method === 'POST') return json(await env.CALL_DESK.cancel(SLUG, m[1]));
  } catch (err) {
    return json({ error: String((err && err.message) || 'That didn’t work. Try again in a minute.').slice(0, 200) }, 400);
  }
  return json({ error: 'Not found' }, 404);
}

function admin(request, env) {
  const auth = request.headers.get('authorization') || '';
  const want = `Bearer ${env.ADMIN_KEY || ''}`;
  if (!env.ADMIN_KEY || env.ADMIN_KEY.length < 16 || auth.length !== want.length) return false;
  let d = 0;
  for (let i = 0; i < auth.length; i++) d |= auth.charCodeAt(i) ^ want.charCodeAt(i);
  return d === 0;
}

function json(b, status = 200) {
  return new Response(JSON.stringify(b), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
}

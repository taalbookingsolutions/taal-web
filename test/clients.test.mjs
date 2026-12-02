// Run with: node --test test/*.test.mjs
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import worker from '../src/worker.js';
import { clientJobs, stripeSigned, missing, scheduleOf } from '../src/clients.js';
import { quote } from '../src/prices.js';

function kv() {
  const m = new Map();
  return {
    m,
    async get(k, o) { const v = m.get(k); if (!v) return null; return o?.type === 'arrayBuffer' ? v.value : v.value; },
    async getWithMetadata(k) { const v = m.get(k); return v ? { value: v.value, metadata: v.metadata } : { value: null, metadata: null }; },
    async delete(k) { m.delete(k); },
    async put(k, value, o = {}) { m.set(k, { value, metadata: o.metadata }); },
    async list({ prefix }) { return { keys: [...m].filter(([k]) => k.startsWith(prefix)).map(([name, v]) => ({ name, metadata: v.metadata })), list_complete: true }; },
  };
}

let env, sent, stripeCalls, briefs;
beforeEach(() => {
  sent = []; stripeCalls = []; briefs = [];
  env = {
    ENQUIRIES: kv(), LICENCES: kv(), CLIENTS: kv(), ASSETS: { fetch: (r) => new Response('portal page ' + new URL(r.url).pathname, { headers: { 'content-type': 'text/html' } }) },
    BOOKING: { async create() { return { ok: true }; }, async createFromBrief(b) { briefs.push(b); return { ok: true, slug: 'flow-yoga-abcde', name: b.name, expires_at: '2027-02-01T00:00:00Z' }; } },
    BOOKING_URL: 'https://app.taal.test', PUBLIC_URL: 'https://taal.test',
    RESEND_API_KEY: 're_test', EMAIL_FROM: 'Tim at taal <hello@taal.test>', CONTACT_EMAIL: 'tim@taal.test',
    CALL_URL: 'https://cal.test/tim', ADMIN_KEY: 'a'.repeat(24),
  };
  globalThis.fetch = async (url, init = {}) => {
    if (url.startsWith('https://api.resend.com')) { sent.push(JSON.parse(init.body)); return Response.json({ id: 'em_1' }); }
    if (url.startsWith('https://api.stripe.com')) {
      const path = url.slice('https://api.stripe.com/v1/'.length);
      const body = Object.fromEntries(new URLSearchParams(init.body || ''));
      stripeCalls.push({ path, body });
      if (path === 'customers') return Response.json({ id: 'cus_1' });
      if (path === 'invoices') return Response.json({ id: 'in_1' });
      if (path.endsWith('/finalize')) return Response.json({ id: 'in_1', hosted_invoice_url: 'https://pay.stripe.test/in_1', number: 'TAAL-0001' });
      if (path === 'checkout/sessions') return Response.json({ id: 'cs_1', url: 'https://checkout.stripe.test/cs_1' });
      return Response.json({ id: 'x' });
    }
    throw new Error('unexpected fetch ' + url);
  };
});

const call = (path, init = {}) => worker.fetch(new Request('https://taal.test' + path, init), env);
const adminPost = (path, body) => call('/api/admin/' + path, { method: 'POST', headers: { authorization: 'Bearer ' + env.ADMIN_KEY, 'content-type': 'application/json' }, body: JSON.stringify(body) });
const jpost = (path, body, method = 'POST') => call(path, { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

async function offered(order = {}) {
  const res = await adminPost('clients', { studio: 'Flow Yoga', name: 'Sam Jones', email: 'Sam@Flow.test', kind: 'yoga', ...order });
  assert.equal(res.status, 200);
  return (await res.json()).client;
}
const signBody = { legal_name: 'Flow Yoga Ltd', address: '1 High St, London SW12', name: 'Sam Jones', title: 'Owner', signature: 'sam jones', accept: true, care: true };

test('prices match the website', () => {
  assert.equal(quote({ apps: true, site: true, plan: '12' }).total, 4400);
  assert.equal(quote({ apps: true, site: true, plan: '24' }).total, 4800);
  const q = quote({ apps: true, site: true, plan: '24' });
  assert.deepEqual([q.start, q.monthly], [600, 175]);
  const once = quote({ apps: true });
  assert.deepEqual([once.total, once.first, once.last], [2900, 1450, 1450]);
  assert.equal(quote({ founding: true }).total, 1330);
});

test('admin needs the key', async () => {
  const res = await call('/api/admin/clients', { method: 'POST', body: '{}' });
  assert.equal(res.status, 401);
});

test('offering an agreement makes a portal and emails the link', async () => {
  const c = await offered({ apps: true, plan: '12' });
  assert.equal(c.stage, 'offered');
  assert.match(c.portal_url, /^https:\/\/taal\.test\/client\/[a-f0-9]{32}$/);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].to[0], 'sam@flow.test');
  assert.match(sent[0].html, /Read and sign/);
  assert.match(sent[0].html, /£600 when you sign, then £235 a month for 12 months/);
  // the portal page itself, and its data
  const token = c.portal_url.split('/').pop();
  const page = await call('/client/' + token);
  assert.match(await page.text(), /portal page \/client/);
  assert.equal(page.headers.get('x-robots-tag'), 'noindex');
  const view = await (await call('/api/client/' + token)).json();
  assert.equal(view.client.studio, 'Flow Yoga');
  assert.equal(view.client.notes, undefined, 'your notes stay private');
  const ag = await (await call(`/api/client/${token}/agreement`)).json();
  assert.match(ag.html, /Over 12 months|for 12 months/);
});

test('a bad token gets nothing', async () => {
  const res = await call('/api/client/' + 'f'.repeat(32));
  assert.equal(res.status, 404);
});

test('signing records who, when and what, and invoices the first half', async () => {
  const c = await offered({ apps: true });
  const token = c.portal_url.split('/').pop();
  sent = [];
  let res = await jpost(`/api/client/${token}/sign`, { ...signBody, signature: 'Someone Else' });
  assert.equal(res.status, 400);
  res = await jpost(`/api/client/${token}/sign`, { ...signBody, accept: false });
  assert.equal(res.status, 400);
  res = await call(`/api/client/${token}/sign`, { method: 'POST', headers: { 'content-type': 'application/json', 'cf-connecting-ip': '81.2.3.4' }, body: JSON.stringify(signBody) });
  assert.equal(res.status, 200);
  const v = (await res.json()).client;
  assert.equal(v.stage, 'signed');
  assert.equal(v.invoices[0].amount, 1450);
  assert.equal(v.invoices[0].status, 'manual', 'without Stripe it waits for you');
  const rec = JSON.parse(env.CLIENTS.m.get(`client:${c.id}`).value);
  assert.equal(rec.signed.ip, '81.2.3.4');
  assert.match(rec.signed.sha256, /^[a-f0-9]{64}$/);
  assert.match(env.CLIENTS.m.get(`signed:${c.id}`).value, /Flow Yoga Ltd of 1 High St/);
  assert.ok(sent.some((e) => e.to[0] === 'sam@flow.test' && /Welcome to taal/.test(e.subject)));
  assert.ok(sent.some((e) => e.to[0] === 'tim@taal.test' && /Signed: Flow Yoga/.test(e.subject)));
  // signing twice doesn't
  assert.equal((await jpost(`/api/client/${token}/sign`, signBody)).status, 400);
  // the printable copy, then countersigned
  let page = await (await call('/agreement/' + token)).text();
  assert.match(page, /Signed for taal: waiting/);
  assert.match(page, /Signing record/);
  const cs = await adminPost('clients/' + c.id, { do: 'countersign' });
  assert.equal(cs.status, 200);
  page = await (await call('/agreement/' + token)).text();
  assert.doesNotMatch(page, /Signed for taal: waiting/);
  assert.match(page, /signed for taal on/);
});

test('with Stripe, signing sends a real invoice', async () => {
  env.STRIPE_SECRET_KEY = 'sk_test_1';
  const c = await offered({ plan: '24', site: true });
  const token = c.portal_url.split('/').pop();
  const v = (await (await jpost(`/api/client/${token}/sign`, signBody)).json()).client;
  assert.deepEqual(stripeCalls.map((s) => s.path), ['customers', 'invoiceitems', 'invoices', 'invoices/in_1/finalize', 'invoices/in_1/send', 'checkout/sessions']);
  assert.equal(stripeCalls[5].body.mode, 'setup', 'one Direct Debit for everything after the first payment');
  assert.match(v.invoices.find((i) => i.kind === 'mandate').terms, /Nothing is taken today/);
  assert.equal(stripeCalls[1].body.amount, '50000');
  assert.equal(stripeCalls[2].body['metadata[ref]'], 'first');
  assert.equal(v.invoices[0].url, 'https://pay.stripe.test/in_1');
  assert.equal(v.invoices[0].status, 'open');
});

test('details save as they go, files upload, and what is missing is listed', async () => {
  const c = await offered();
  const token = c.portal_url.split('/').pop();
  assert.equal((await jpost(`/api/client/${token}/brief`, { part: 'classes', data: [] }, 'PUT')).status, 400, 'not before signing');
  await jpost(`/api/client/${token}/sign`, signBody);
  assert.equal((await jpost(`/api/client/${token}/brief`, { part: 'classes', data: [] }, 'PUT')).status, 400, 'not before the first payment');
  sent = [];
  await adminPost('clients/' + c.id, { do: 'paid', ref: 'first' });
  assert.ok(sent.some((e) => /build document is open/.test(e.subject)), 'paying opens the build document');
  let res = await jpost(`/api/client/${token}/brief`, { part: 'classes', data: [{ name: 'Vinyasa', minutes: 60 }] }, 'PUT');
  assert.equal(res.status, 200);
  assert.equal((await jpost(`/api/client/${token}/brief`, { part: 'nonsense', data: {} }, 'PUT')).status, 400);
  await jpost(`/api/client/${token}/brief`, { part: 'studio', data: { about: 'Calm.', address: 'Balham' } }, 'PUT');
  const fd = new FormData();
  fd.append('section', 'logo');
  fd.append('file', new File([new Uint8Array([137, 80, 78, 71])], 'logo.png', { type: 'image/png' }));
  res = await call(`/api/client/${token}/files`, { method: 'POST', body: fd });
  assert.equal(res.status, 200);
  const { file } = await res.json();
  const bad = new FormData(); bad.append('section', 'photos'); bad.append('file', new File(['x'], 'notes.exe', { type: 'application/octet-stream' }));
  assert.equal((await call(`/api/client/${token}/files`, { method: 'POST', body: bad })).status, 400);
  const img = await call(`/api/client/${token}/files/${file.id}`);
  assert.equal(img.headers.get('content-type'), 'image/png');
  const rec = JSON.parse(env.CLIENTS.m.get(`client:${c.id}`).value);
  assert.equal(rec.stage, 'building');
  const gaps = missing(rec);
  assert.ok(gaps.includes('Your timetable'));
  assert.ok(!gaps.includes('Your logo'));
  sent = [];
  res = await call(`/api/client/${token}/submit`, { method: 'POST' });
  const out = await res.json();
  assert.ok(out.missing.includes('Your team'));
  assert.ok(sent.some((e) => /sent their details/.test(e.subject)));
  assert.equal(briefs.length, 1, 'sending it builds their app straight away');
  assert.equal(out.client.stage, 'building');
});

test('demo, review, changes, approval and go-live', async () => {
  const c = await offered({ plan: 'once' });
  const token = c.portal_url.split('/').pop();
  await jpost(`/api/client/${token}/sign`, signBody);
  await adminPost('clients/' + c.id, { do: 'paid', ref: 'first' });
  await jpost(`/api/client/${token}/brief`, { part: 'brand', data: { colour: '#5E2C4E', accent: '#D8BF8C', font: 'elegant' } }, 'PUT');
  await jpost(`/api/client/${token}/brief`, { part: 'timetable', data: [{ day: 'Monday', time: '07:00', class: 'Vinyasa', teacher: 'Ana' }] }, 'PUT');
  assert.equal((await jpost(`/api/client/${token}/approve`, {})).status, 400, 'nothing to approve yet');
  let r = await (await adminPost('clients/' + c.id, { do: 'demo' })).json();
  assert.equal(r.client.demo.slug, 'flow-yoga-abcde');
  assert.equal(briefs[0].brand_color, '#5E2C4E');
  assert.equal(briefs[0].timetable[0].class, 'Vinyasa');
  sent = [];
  r = await (await adminPost('clients/' + c.id, { do: 'review' })).json();
  assert.equal(r.client.stage, 'review');
  assert.match(sent[0].subject, /ready to review/);
  const view = (await (await call('/api/client/' + token)).json()).client;
  assert.equal(view.demo.member_url, 'https://app.taal.test/?s=flow-yoga-abcde');
  await jpost(`/api/client/${token}/request`, { text: 'Make the logo bigger' });
  r = await (await adminPost('clients/' + c.id, { do: 'review' })).json();
  assert.equal(r.client.review_round, 2);
  assert.equal((await jpost(`/api/client/${token}/approve`, {})).status, 200);
  sent = [];
  r = await (await adminPost('clients/' + c.id, { do: 'live' })).json();
  assert.equal(r.client.stage, 'live');
  const last = r.client.invoices.find((i) => i.ref === 'last');
  assert.equal(last.amount, 950);
  assert.ok(sent.some((e) => /is live/.test(e.subject)));
});

test('monthly plans become a Direct Debit link at go-live, and stop after the agreed payments', async () => {
  env.STRIPE_SECRET_KEY = 'sk_test_1';
  env.STRIPE_WEBHOOK_SECRET = 'whsec_1';
  const c = await offered({ plan: '12', apps: true });
  const token = c.portal_url.split('/').pop();
  await jpost(`/api/client/${token}/sign`, { ...signBody, care: false });
  await adminPost('clients/' + c.id, { do: 'demo' });
  await adminPost('clients/' + c.id, { do: 'review' });
  await jpost(`/api/client/${token}/approve`, {});
  stripeCalls = [];
  const r = await (await adminPost('clients/' + c.id, { do: 'live' })).json();
  const plan = r.client.invoices.find((i) => i.ref === 'plan');
  assert.equal(plan.url, 'https://checkout.stripe.test/cs_1');
  const cs = stripeCalls.find((s) => s.path === 'checkout/sessions').body;
  assert.equal(cs['line_items[0][price_data][unit_amount]'], '23500');
  assert.equal(cs['payment_method_types[0]'], 'bacs_debit');
  // Stripe tells us it's set up: we set it to stop after 12 payments
  const payload = JSON.stringify({ type: 'checkout.session.completed', data: { object: { subscription: 'sub_1', metadata: { client_id: c.id, ref: 'plan' } } } });
  const t = Math.floor(Date.now() / 1000);
  const sig = createHmac('sha256', 'whsec_1').update(`${t}.${payload}`).digest('hex');
  stripeCalls = [];
  let res = await call('/api/stripe', { method: 'POST', headers: { 'stripe-signature': `t=${t},v1=${sig}` }, body: payload });
  assert.equal(res.status, 200);
  const cancel = stripeCalls.find((s) => s.path === 'subscriptions/sub_1');
  const months = (Number(cancel.body.cancel_at) * 1000 - Date.now()) / (30.44 * 86400000);
  assert.ok(months > 11.7 && months < 12, `cancel after 12 payments, got ${months}`);
  res = await call('/api/stripe', { method: 'POST', headers: { 'stripe-signature': `t=${t},v1=${'0'.repeat(64)}` }, body: payload });
  assert.equal(res.status, 401);
});

test('with the Direct Debit set up at signing, go-live takes everything on schedule with no new links', async () => {
  env.STRIPE_SECRET_KEY = 'sk_test_1';
  env.STRIPE_WEBHOOK_SECRET = 'whsec_1';
  const c = await offered({ plan: '12', apps: true });
  const token = c.portal_url.split('/').pop();
  await jpost(`/api/client/${token}/sign`, { ...signBody, care: true });
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => (String(url).includes('setup_intents/seti_1') ? Response.json({ id: 'seti_1', payment_method: 'pm_bacs_1' }) : realFetch(url, init));
  const payload = JSON.stringify({ type: 'checkout.session.completed', data: { object: { mode: 'setup', setup_intent: 'seti_1', customer: 'cus_1', metadata: { client_id: c.id, ref: 'mandate' } } } });
  const t = Math.floor(Date.now() / 1000);
  const sig = createHmac('sha256', 'whsec_1').update(`${t}.${payload}`).digest('hex');
  stripeCalls = [];
  assert.equal((await call('/api/stripe', { method: 'POST', headers: { 'stripe-signature': `t=${t},v1=${sig}` }, body: payload })).status, 200);
  assert.ok(stripeCalls.some((s) => s.path === 'customers/cus_1' && s.body['invoice_settings[default_payment_method]'] === 'pm_bacs_1'));
  await adminPost('clients/' + c.id, { do: 'demo' });
  await adminPost('clients/' + c.id, { do: 'review' });
  await jpost(`/api/client/${token}/approve`, {});
  stripeCalls = [];
  const r = await (await adminPost('clients/' + c.id, { do: 'live' })).json();
  const subs = stripeCalls.filter((s) => s.path === 'subscriptions');
  assert.equal(subs.length, 2, 'the monthly plan and the care plan, both on the Direct Debit');
  assert.ok(subs.every((s) => s.body.default_payment_method === 'pm_bacs_1'));
  assert.ok(subs.some((s) => s.body.trial_end), 'care starts a year on');
  assert.ok(!stripeCalls.some((s) => s.path === 'checkout/sessions'), 'no new links to click');
  assert.equal(r.client.invoices.find((i) => i.ref === 'plan').status, 'active');
  globalThis.fetch = realFetch;
});

test('stripe signatures: right secret, recent time', async () => {
  const body = '{"a":1}', t = Math.floor(Date.now() / 1000);
  const v1 = createHmac('sha256', 's').update(`${t}.${body}`).digest('hex');
  assert.equal(await stripeSigned('s', body, `t=${t},v1=${v1}`), true);
  assert.equal(await stripeSigned('other', body, `t=${t},v1=${v1}`), false);
  assert.equal(await stripeSigned('s', body, `t=${t - 1000},v1=${v1}`), false);
});

test('call summaries go an hour after a booked call, then two follow-ups, and stop once offered', async () => {
  const at = Date.parse('2026-12-01T10:00:00Z');
  await env.ENQUIRIES.put('lead:cal-1', '{}', { metadata: { type: 'call', booked: true, name: 'Ana Lee', email: 'ana@studio.test', studio: 'Studio A', call_at: '2026-12-01T10:00:00Z', created_at: '2026-11-28T10:00:00Z', summary_note: 'You mentioned 400 members on Glofox.' } });
  assert.equal(await clientJobs(env, at + 30 * 60000), 0, 'not during the call');
  assert.equal(await clientJobs(env, at + 70 * 60000), 1);
  assert.match(sent[0].subject, /Following up on our call/);
  assert.match(sent[0].html, /400 members on Glofox/);
  assert.match(sent[0].html, /taal-overview\.pdf/);
  assert.equal(await clientJobs(env, at + 2 * 3600000), 0, 'only once');
  assert.equal(await clientJobs(env, at + 6 * 86400000), 1);
  assert.match(sent[1].subject, /Any questions/);
  // offered an agreement: no more follow-ups
  await adminPost('clients', { studio: 'Studio A', name: 'Ana Lee', email: 'ana@studio.test' });
  sent = [];
  assert.equal(await clientJobs(env, at + 13 * 86400000), 0);
});

test('leads can carry a note, be held or closed', async () => {
  await env.ENQUIRIES.put('lead:cal-2', '{}', { metadata: { type: 'call', booked: true, email: 'b@b.test', call_at: '2026-12-01T10:00:00Z', created_at: '2026-11-28T10:00:00Z' } });
  const r = await (await adminPost('leads/cal-2', { summary_hold: true, summary_note: 'hi' })).json();
  assert.equal(r.lead.summary_hold, true);
  assert.equal(await clientJobs(env, Date.parse('2026-12-01T12:00:00Z')), 0);
});

test('upload reminders three days after the build document opens', async () => {
  const c = await offered();
  const token = c.portal_url.split('/').pop();
  await jpost(`/api/client/${token}/sign`, signBody);
  await adminPost('clients/' + c.id, { do: 'paid', ref: 'first' });
  sent = [];
  const nine = new Date(); nine.setUTCDate(nine.getUTCDate() + 4); nine.setUTCHours(9, 17, 0, 0);
  assert.equal(await clientJobs(env, nine.getTime()), 1);
  assert.match(sent[0].subject, /what we need to build Flow Yoga/);
  assert.equal(await clientJobs(env, nine.getTime() + 3600000 * 24), 0, 'not again the next day');
});

test('reminders to sign after five and twelve days, then nothing', async () => {
  await offered();
  sent = [];
  // The first 09:17 UTC at least n days after it was sent (the reminders run once a day then).
  const t0 = Date.now();
  const day = (n) => { const d = new Date(t0 + n * 86400000); if (d.getUTCHours() * 60 + d.getUTCMinutes() > 9 * 60 + 17) d.setUTCDate(d.getUTCDate() + 1); d.setUTCHours(9, 17, 0, 0); return d.getTime(); };
  assert.equal(await clientJobs(env, day(3)), 0, 'not yet');
  assert.equal(await clientJobs(env, day(5)), 1);
  assert.match(sent[0].subject, /Flow Yoga agreement is ready when you are/);
  assert.match(sent[0].text, /Read and sign: https:\/\/taal.test\/client\//);
  assert.equal(await clientJobs(env, day(6)), 0, 'once');
  assert.equal(await clientJobs(env, day(12)), 1);
  assert.match(sent[1].subject, /Last note from me/);
  assert.equal(await clientJobs(env, day(14)), 0);
});

test('no reminder to sign once signed', async () => {
  const c = await offered();
  await jpost(`/api/client/${c.portal_url.split('/').pop()}/sign`, signBody);
  sent = [];
  const d = new Date(Date.now() + 6 * 86400000); d.setUTCHours(9, 17, 0, 0);
  await clientJobs(env, d.getTime());
  assert.ok(!sent.some((m) => /ready when you are/.test(m.subject)));
});

test('their member export opens in their own app, as CSV, through a 30 minute link', async () => {
  const c = await offered();
  const token = c.portal_url.split('/').pop();
  await jpost(`/api/client/${token}/sign`, signBody);
  await adminPost('clients/' + c.id, { do: 'paid', ref: 'first' });
  const xlsx = (await import('node:fs')).readFileSync(new URL('./fixtures/export.xlsx', import.meta.url));
  const fd = new FormData(); fd.append('section', 'members');
  fd.append('file', new File([xlsx], 'members.xlsx', { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
  assert.equal((await call(`/api/client/${token}/files`, { method: 'POST', body: fd })).status, 200);
  assert.equal((await adminPost(`clients/${c.id}/import-link`, {})).status, 400, 'needs their back office address');
  assert.equal((await adminPost('clients/' + c.id, { do: 'app_url', url: 'http://not-secure.test' })).status, 400);
  await adminPost('clients/' + c.id, { do: 'app_url', url: 'https://app.flowyoga.test/admin/' });
  const link = await (await adminPost(`clients/${c.id}/import-link`, {})).json();
  assert.match(link.url, /^https:\/\/app\.flowyoga\.test\/admin\/#data\?from=https%3A%2F%2Ftaal\.test%2Fapi%2Fimport%2F[a-f0-9]{32}$/);
  const from = decodeURIComponent(link.url.split('from=')[1]);
  const res = await call(new URL(from).pathname);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('cache-control'), 'no-store');
  const csv = await res.text();
  assert.match(csv, /^First Name,Surname,Email,Membership Type,Paid Until,Credits Remaining\n/);
  assert.match(csv, /Amy,Bell,amy\.b@example\.com,Gold,2027-02-28,6/);
  assert.match(csv, /"Ben, Jr",Cole/);
  assert.equal((await call('/api/import/' + 'a'.repeat(32))).status, 404, 'a made-up link finds nothing');
});

test('the example client is branded, built and never emails or charges anyone', async () => {
  env.STRIPE_SECRET_KEY = 'sk_test_x';
  const res = await adminPost('clients/example', {});
  assert.equal(res.status, 200);
  const c = (await res.json()).client;
  assert.equal(c.example, true);
  assert.equal(c.stage, 'review');
  assert.equal(c.brand.colour, '#5B3A6B');
  assert.ok(c.brand.logo);
  assert.equal(briefs.length, 1);
  assert.equal(briefs[0].brand_color, '#5B3A6B');
  assert.equal(stripeCalls.length, 0);
  assert.equal(sent.length, 0);
  const page = await (await call('/api/client/' + c.token)).json();
  assert.equal(page.client.brand.colour, '#5B3A6B');
  assert.equal(page.client.example, true);
  assert.equal(page.client.journey.call !== null, true);
  // Acting on it stays quiet too, and making it again replaces it.
  await adminPost('clients/' + c.id, { do: 'review' });
  assert.equal(stripeCalls.length, 0);
  assert.equal(sent.length, 0);
  await adminPost('clients/example', {});
  const list = await (await call('/api/admin/clients', { headers: { authorization: 'Bearer ' + env.ADMIN_KEY } })).json();
  assert.equal(list.clients.filter((x) => x.example).length, 1);
});

test('every payment has its date, and monthly payments can be recorded by hand', async () => {
  const sc = scheduleOf({ order: { apps: true, site: true, plan: '12', care: true }, stage: 'building', signed: { at: '2026-11-23T10:00:00Z' }, go_live: '2027-01-15',
    invoices: [{ ref: 'first', status: 'paid', paid_at: '2026-11-24T10:00:00Z' }] });
  assert.deepEqual(sc.rows.map((r) => [r.key, r.date, r.status]), [['first', '2026-11-24', 'paid'], ['plan', '2027-01-15', 'later'], ['care', '2028-01-15', 'later']]);
  assert.equal(sc.rows[1].until, '2027-12-15');
  assert.deepEqual([sc.total, sc.paid, sc.left], [4400, 800, 3600]);
  const once = scheduleOf({ order: { plan: 'once' }, stage: 'live', live_at: '2027-02-01T09:00:00Z', signed: {}, invoices: [{ ref: 'first', status: 'paid' }, { ref: 'last', status: 'manual' }] });
  assert.deepEqual(once.rows.map((r) => r.status), ['paid', 'due']);

  const c = await offered({ plan: '12', apps: true });
  let r = await (await adminPost('clients/' + c.id, { do: 'quote', plan: '24', apps: true })).json();
  assert.match(r.pay_line, /24 months/);
  assert.equal((await (await call('/api/admin/clients/' + c.id, { headers: { authorization: 'Bearer ' + env.ADMIN_KEY } })).json()).client.order.plan, '12');
  r = await (await adminPost('clients/' + c.id, { do: 'plan_payment', ref: 'plan', n: 1 })).json();
  assert.equal(r.client.schedule.rows.find((x) => x.key === 'plan').done, 1);
  r = await (await adminPost('clients/' + c.id, { do: 'plan_payment', ref: 'plan', n: -1 })).json();
  assert.equal(r.client.schedule.rows.find((x) => x.key === 'plan').done, 0);
});

test('the tailored overview is written from ticks, in the colours of their demo, with real savings only', async () => {
  const { touchJourney } = await import('../src/journey.js');
  const { orderFromPicks, savings } = await import('../src/overview.js');
  await touchJourney(env, { email: 'sam@lift.test', name: 'Sam Lee', studio: 'Lift Club', kind: 'fitness', brand: { colour: '#C2410C', font: 'bold' } });
  const res = await adminPost('overview', { email: 'sam@lift.test', system: 'Glofox', cost: 320, when: 'contract', month: '2027-03', picks: ['app', 'dd', 'team', 'nonsense'], order: { apps: true, plan: '12' } });
  assert.equal(res.status, 200);
  const page = await (await call(new URL((await res.json()).url).pathname)).text();
  assert.match(page, /\.cover \{[^}]*background:#c2410c/i);
  assert.match(page, /Glofox, about £320 a month/);
  assert.match(page, /When your current contract ends, in March 2027/);
  assert.match(page, /Memberships by Direct Debit/);
  assert.match(page, /Your rota, cover and pay in one place/);
  assert.match(page, /for setup to pay for itself/);
  assert.deepEqual(orderFromPicks('Booking system and your own apps, over 24 months, with the care plan', 'trainer'), { tier: 'solo', apps: true, site: false, plan: '24', founding: false, care: true });
  assert.equal(savings({ cost: 25 }, quote({ apps: true })), null);
});

test('someone can have a copy of everything held about them, or have it deleted', async () => {
  const H = { authorization: 'Bearer ' + env.ADMIN_KEY };
  await env.ENQUIRIES.put('lead:x1', JSON.stringify({ name: 'Ana' }), { metadata: { type: 'demo', email: 'ana@flow.test', studio: 'Flow' } });
  await env.ENQUIRIES.put('msg:ana@flow.test', JSON.stringify([{ at: '2026-12-01T00:00:00Z', from: 'them', text: 'Hi' }]));
  await env.ENQUIRIES.put('unsub:ana@flow.test', '2026-12-01');
  const out = await (await call('/api/admin/clients/person?email=ana@flow.test', { headers: H })).json();
  assert.equal(out.leads.length, 1);
  assert.equal(out.messages[0].text, 'Hi');
  assert.equal(out.unsubscribed, true);
  const del = await (await call('/api/admin/clients/person?email=ana@flow.test', { method: 'DELETE', headers: H })).json();
  assert.equal(del.deleted, 1);
  assert.equal(await env.ENQUIRIES.get('lead:x1'), null);
  assert.equal(await env.ENQUIRIES.get('msg:ana@flow.test'), null);
  assert.ok(await env.ENQUIRIES.get('unsub:ana@flow.test'));
  assert.equal((await call('/api/admin/clients/person?email=ana@flow.test')).status, 401);
});

test('changes they asked for are ticked off, shown on their page, and they are told in one email', async () => {
  const c = (await (await adminPost('clients/example', {})).json()).client;
  await jpost(`/api/client/${c.token}/request`, { text: 'Make the logo bigger' });
  let full = (await (await call('/api/admin/clients/' + c.id, { headers: { authorization: 'Bearer ' + env.ADMIN_KEY } })).json()).client;
  assert.equal(full.waiting, 'You: their changes');
  const ats = full.requests.map((r) => r.at);
  const r = await (await adminPost('clients/' + c.id, { do: 'requests_done', ats, reply: 'All in.' })).json();
  assert.equal(r.client.waiting, 'Them: to review');
  assert.ok(r.client.requests.every((x) => x.done_at && x.reply === 'All in.'));
  const page = (await (await call('/api/client/' + c.token)).json()).client;
  assert.ok(page.requests.every((x) => x.done_at));
  // The example's address goes nowhere, but the email is in their log.
  const log = await (await call('/api/admin/thread?email=' + encodeURIComponent(c.email), { headers: { authorization: 'Bearer ' + env.ADMIN_KEY } })).json();
  assert.match(log.emails.at(-1).subject, /^Done: 2 changes to Flow Yoga/);
  const back = await (await adminPost('clients/' + c.id, { do: 'request_reopen', at: ats[0] })).json();
  assert.equal(back.client.requests[0].done_at, undefined);
});

test('by hand: your own overview PDF, a changed demo, documents and steps agreed outside the portal', async () => {
  const H = { authorization: 'Bearer ' + env.ADMIN_KEY };
  assert.equal((await adminPost('clients/example-call', {})).status, 200);
  const leads = (await (await call('/api/admin/leads', { headers: H })).json()).leads;
  assert.equal(leads.filter((l) => l.example).length, 2);
  assert.equal(sent.length, 0);
  // Your own PDF replaces the generated overview at the same link.
  const fd = new FormData(); fd.append('email', 'sam@example.com'); fd.append('file', new File([new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31])], 'Lift Club.pdf', { type: 'application/pdf' }));
  const up = await (await call('/api/admin/overview/pdf', { method: 'POST', headers: H, body: fd })).json();
  const pdf = await call(new URL(up.url).pathname);
  assert.equal(pdf.headers.get('content-type'), 'application/pdf');
  const bad = new FormData(); bad.append('email', 'sam@example.com'); bad.append('file', new File(['hello'], 'x.pdf'));
  assert.equal((await call('/api/admin/overview/pdf', { method: 'POST', headers: H, body: bad })).status, 400);
  // A changed demo, by its full address.
  const d = await (await adminPost('overview/demo', { email: 'sam@example.com', url: 'https://app.taal.test/admin/?s=lift-club-k3x9p' })).json();
  assert.equal(d.slug, 'lift-club-k3x9p');
  // A client: signed on paper, a document from you they can't delete, details and approval by email.
  const c = await offered({ plan: 'once' });
  let r = await (await adminPost('clients/' + c.id, { do: 'signed_offline', name: 'Sam Jones', date: '2026-12-01' })).json();
  assert.equal(r.client.stage, 'signed');
  assert.equal(r.client.signed.method, 'outside the portal');
  assert.ok(r.client.invoices.some((i) => i.ref === 'first'));
  const doc = new FormData(); doc.append('label', 'Signed agreement'); doc.append('file', new File(['%PDF-1'], 'signed.pdf', { type: 'application/pdf' }));
  r = await (await call(`/api/admin/clients/${c.id}/docs`, { method: 'POST', headers: H, body: doc })).json();
  const fid = r.client.files.find((f) => f.section === 'docs').id;
  assert.equal((await call(`/api/client/${c.token}/files/${fid}`, { method: 'DELETE' })).status, 403);
  r = await (await adminPost('clients/' + c.id, { do: 'details_received' })).json();
  assert.ok(r.client.brief_submitted);
  r = await (await adminPost('clients/' + c.id, { do: 'demo_link', url: 'https://app.taal.test/?s=flow-yoga-k3x9p' })).json();
  assert.equal(r.client.demo.slug, 'flow-yoga-k3x9p');
  r = await (await adminPost('clients/' + c.id, { do: 'approved_offline', how: 'on a call' })).json();
  assert.equal(r.client.stage, 'approved');
});

test('the calendar shows every path to live, with estimates where nothing is set yet', async () => {
  const c = await offered({ plan: '12', apps: true, care: true });
  await adminPost('clients/' + c.id, { do: 'signed_offline', name: 'Sam', date: '2026-12-01' });
  await adminPost('clients/' + c.id, { do: 'go_live', date: '2027-01-20' });
  const cal = await (await call('/api/admin/clients/calendar', { headers: { authorization: 'Bearer ' + env.ADMIN_KEY } })).json();
  const p = cal.paths.find((x) => x.id === c.id);
  assert.deepEqual([p.signed, p.details, p.detailsEst, p.live, p.liveEst], ['2026-12-01', '2026-12-08', true, '2027-01-20', false]);
  const kinds = cal.events.filter((e) => e.id === c.id).map((e) => [e.date, e.kind]);
  assert.ok(kinds.some(([d, k]) => d === '2027-01-20' && k === 'live'));
  assert.ok(kinds.some(([d, k]) => d === '2028-01-20' && k === 'money'));
});

test('needs you now: calls today, overviews to send, your client steps, money due and partner lists', async () => {
  const soon = new Date(Date.now() + 2 * 3600000).toISOString();
  const held = new Date(Date.now() - 2 * 86400000).toISOString();
  await env.ENQUIRIES.put('lead:n-1', '{}', { metadata: { type: 'call', booked: true, studio: 'Today Studio', email: 't@t.test', call_at: soon, created_at: held } });
  await env.ENQUIRIES.put('lead:n-2', '{}', { metadata: { type: 'call', booked: true, studio: 'Held Studio', email: 'h@h.test', call_at: held, created_at: held } });
  await env.ENQUIRIES.put('lead:n-3', '{}', { metadata: { type: 'call', booked: true, studio: 'Gone Studio', email: 'g@g.test', call_at: held, created_at: held, closed: true } });
  const c = await offered();
  await jpost(`/api/client/${c.token}/sign`, signBody);
  await env.CLIENTS.put('plist:pc1:l1', '{}', { metadata: { status: 'waiting', at: held, n: 3 } });
  await env.CLIENTS.put('partner:pc1', JSON.stringify({ code: 'pc1', name: 'Pat Partner' }), { metadata: { code: 'pc1', name: 'Pat Partner' } });
  const { items } = await (await call('/api/admin/clients/needs', { headers: { authorization: 'Bearer ' + env.ADMIN_KEY } })).json();
  const ukToday = new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/London' });
  const callToday = items.find((i) => i.who === 'Today Studio');
  if (new Date(soon).toLocaleDateString('en-CA', { timeZone: 'Europe/London' }) === ukToday) assert.match(callToday.what, /^Call today at/);
  assert.ok(items.some((i) => i.who === 'Held Studio' && /overview/.test(i.what)), 'overview to send after a held call');
  assert.ok(!items.some((i) => i.who === 'Gone Studio'), 'closed leads are left out');
  assert.ok(items.some((i) => i.who === 'Flow Yoga' && i.kind === 'client' && /countersign/i.test(i.what)), 'your step on a client');
  assert.ok(items.some((i) => i.who === 'Flow Yoga' && i.kind === 'money'), 'first payment due');
  assert.ok(items.some((i) => i.who === 'Pat Partner' && /1 studio list/.test(i.what)));
  assert.deepEqual(items.map((i) => i.rank), items.map((i) => i.rank).slice().sort((a, b) => a - b), 'most urgent first');
  // The clients list carries what the list needs without opening each record.
  const { clients } = await (await call('/api/admin/clients', { headers: { authorization: 'Bearer ' + env.ADMIN_KEY } })).json();
  assert.ok(clients[0].owed > 0);
  assert.ok(clients[0].stage_at);
  assert.equal(typeof clients[0].requests, 'number');
});

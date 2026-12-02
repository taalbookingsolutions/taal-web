// Run with: node --test test/*.test.mjs
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/worker.js';
import { parseList, nameKey, siteKey, clientPart } from '../src/partners.js';

function kv() {
  const m = new Map();
  return {
    m,
    async get(k) { const v = m.get(k); return v ? v.value : null; },
    async getWithMetadata(k) { const v = m.get(k); return v ? { value: v.value, metadata: v.metadata } : { value: null, metadata: null }; },
    async delete(k) { m.delete(k); },
    async put(k, value, o = {}) { m.set(k, { value, metadata: o.metadata }); },
    async list({ prefix }) { return { keys: [...m].filter(([k]) => k.startsWith(prefix)).map(([name, v]) => ({ name, metadata: v.metadata })), list_complete: true }; },
  };
}

let env, sent;
beforeEach(() => {
  sent = [];
  env = {
    ENQUIRIES: kv(), CLIENTS: kv(), LICENCES: kv(), ASSETS: { fetch: (r) => new Response('page ' + new URL(r.url).pathname, { headers: { 'content-type': 'text/html' } }) },
    PUBLIC_URL: 'https://taal.test', RESEND_API_KEY: 're_test', EMAIL_FROM: 'Tim at taal <hello@taal.test>', CONTACT_EMAIL: 'tim@taal.test', ADMIN_KEY: 'a'.repeat(24),
  };
  globalThis.fetch = async (url, init = {}) => {
    if (url.startsWith('https://api.resend.com')) { sent.push(JSON.parse(init.body)); return Response.json({ id: 'em_1' }); }
    throw new Error('unexpected fetch ' + url);
  };
});

const call = (path, init = {}) => worker.fetch(new Request('https://taal.test' + path, init), env);
const admin = (path, body) => call('/api/admin/' + path, body ? { method: 'POST', headers: { authorization: 'Bearer ' + env.ADMIN_KEY, 'content-type': 'application/json' }, body: JSON.stringify(body) } : { headers: { authorization: 'Bearer ' + env.ADMIN_KEY } });
async function partner(name = 'Sam Lee', code = 'sam', email = 'sam@p.test') {
  const r = await admin('partners', { name, email, code });
  assert.equal(r.status, 200);
  const pt = (await r.json()).partner;
  return { ...pt, token: pt.page_url.split('/').pop() };
}
const sendList = (token, text) => call(`/api/partner/${token}/list`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text }) });

test('lists read CSV, pasted Excel rows and plain names, skipping a header', () => {
  assert.deepEqual(parseList('Studio,Area,Website\nFlow Yoga,Clapham,flowyoga.co.uk\n"Lift, Club",Battersea,'), [
    { studio: 'Flow Yoga', area: 'Clapham', website: 'flowyoga.co.uk', contact: '' },
    { studio: 'Lift, Club', area: 'Battersea', website: '', contact: '' },
  ]);
  assert.equal(parseList('Name\tTown\nCore Club\tLeeds')[0].area, 'Leeds');
  assert.deepEqual(parseList('One Studio\nTwo Studio').map((r) => r.studio), ['One Studio', 'Two Studio']);
  assert.equal(nameKey('The Flow Yoga Studio Ltd'), nameKey('flow yoga'));
  assert.equal(siteKey('https://www.FlowYoga.co.uk/about'), 'flowyoga.co.uk');
  assert.equal(siteKey('@flow.yoga'), 'ig:flow.yoga');
});

test('commission is the rate of each setup payment as it comes in', () => {
  const c = { stage: 'live', signed: { at: '2026-12-01T00:00:00Z' }, order: { apps: true, plan: 'once' },
    invoices: [{ ref: 'first', status: 'paid', amount: 1450 }, { ref: 'last', status: 'manual', amount: 1450 }] };
  const x = clientPart(c, 20);
  assert.equal(x.commission, 580);
  assert.equal(x.earned, 290);
  assert.deepEqual(x.schedule.map((s) => s.status), ['paid', 'due']);
  const m = clientPart({ stage: 'live', signed: {}, order: { apps: true, site: true, plan: '12' }, invoices: [{ ref: 'first', status: 'paid' }, { ref: 'plan', status: 'active', payments: 2 }] }, 20);
  assert.equal(m.commission, 880);
  assert.equal(m.earned, 160 + 2 * 60);
});

test('admin adds a partner and only the key can', async () => {
  assert.equal((await call('/api/admin/partners')).status, 401);
  const pt = await partner();
  assert.equal(pt.code, 'sam');
  assert.equal(pt.rate, 20);
  assert.match(pt.page_url, /^https:\/\/taal\.test\/partner\/[a-f0-9]{32}$/);
  const again = await admin('partners', { name: 'Sam Other', email: 'o@p.test', code: 'sam' });
  assert.equal(again.status, 409);
  const page = await call('/partner/' + pt.token);
  assert.equal(await page.text(), 'page /partner');
  assert.equal(page.headers.get('x-robots-tag'), 'noindex');
});

test('a partner sees their own leads in full and nobody else\'s', async () => {
  const pt = await partner();
  await env.ENQUIRIES.put('lead:1', '{}', { metadata: { type: 'demo', studio: 'Flow Yoga', name: 'Ana', email: 'ana@flow.test', ref: 'sam', created_at: '2026-12-01T10:00:00Z' } });
  await env.ENQUIRIES.put('lead:2', '{}', { metadata: { type: 'call', booked: true, studio: 'Flow Yoga', name: 'Ana', email: 'ANA@flow.test', phone: '07700 900000', ref: 'sam', call_at: '2099-01-01T10:00:00Z', created_at: '2026-12-02T10:00:00Z' } });
  await env.ENQUIRIES.put('lead:3', '{}', { metadata: { type: 'demo', studio: 'Other Gym', email: 'x@o.test', ref: 'jo', created_at: '2026-12-01T10:00:00Z' } });
  const d = (await (await call('/api/partner/' + pt.token)).json()).partner;
  assert.equal(d.studios.length, 1);
  assert.equal(d.studios[0].phone, '07700 900000');
  assert.equal(d.studios[0].stage.label, 'Call booked');
  assert.equal(d.link, 'https://taal.test/r/sam');
  assert.equal((await call('/api/partner/' + 'f'.repeat(32))).status, 404);
  // Asked to be kept private: only the studio and how far it's got.
  const r = await admin('leads/2', { partner_hidden: true });
  assert.equal(r.status, 200);
  const h = (await (await call('/api/partner/' + pt.token)).json()).partner.studios[0];
  assert.equal(h.hidden, true);
  assert.equal(h.email, undefined);
  assert.equal(h.phone, undefined);
});

test('lists are checked for clashes, then approved and kept for that partner', async () => {
  const sam = await partner();
  const jo = await partner('Jo Bell', 'jo', 'jo@p.test');
  await env.ENQUIRIES.put('lead:1', '{}', { metadata: { type: 'demo', studio: 'Talking Studio', email: 't@t.test', created_at: '2026-12-01T10:00:00Z' } });
  let r = await sendList(sam.token, 'Studio,Area,Website\nFlow Yoga,Clapham,flowyoga.co.uk\nTalking Studio,,\nflow yoga ltd,,');
  assert.equal(r.status, 200);
  let d = (await r.json()).partner;
  assert.deepEqual(d.lists[0].rows.map((x) => x.status), ['waiting', 'taken', 'taken']);
  assert.deepEqual(d.lists[0].rows.map((x) => x.why), ['', 'Already talking to taal', 'Twice in this list']);
  assert.equal(sent.at(-1).to[0], 'tim@taal.test');

  // Jo asks for the same studio by website: flagged, and Jo never learns it was Sam.
  r = await sendList(jo.token, 'The Flow Yoga Studio,,https://www.flowyoga.co.uk');
  const joRow = (await r.json()).partner.lists[0].rows[0];
  assert.equal(joRow.why, 'Someone else is approaching them');

  // You approve Sam's: the studio is Sam's for six months and Sam is emailed.
  const list = (await (await admin('partners/sam')).json()).partner.lists[0];
  r = await admin('partners/sam', { action: 'decide', list: list.id, rows: { 0: 'approved', 1: 'approved' }, reply: 'Good luck in Clapham.' });
  d = (await r.json()).partner;
  assert.deepEqual(d.lists[0].rows.map((x) => x.status), ['approved', 'taken', 'taken']);
  assert.match(sent.at(-1).subject, /1 studio approved/);
  assert.ok(env.CLIENTS.m.has('claim:' + nameKey('Flow Yoga')));
  assert.ok(env.CLIENTS.m.has('claim:flowyoga.co.uk'));

  // A later list from Jo with it, by name alone, is now taken.
  r = await sendList(jo.token, 'Flow Yoga');
  assert.equal((await r.json()).partner.lists[0].rows[0].why, 'Someone else is approaching them');
  // and Sam's own approved studio shows as Sam's.
  r = await sendList(sam.token, 'Flow Yoga');
  assert.equal((await r.json()).partner.lists[0].rows[0].why, 'Already one of yours');
});

test('payouts to a partner show what is still due', async () => {
  const pt = await partner();
  const id = 'c1';
  await env.CLIENTS.put(`client:${id}`, JSON.stringify({ id, studio: 'Flow Yoga', email: 'ana@flow.test', ref: 'sam', stage: 'building', signed: { at: '2026-12-01T00:00:00Z' }, order: { plan: 'once' }, invoices: [{ ref: 'first', status: 'paid', amount: 950 }], created_at: '2026-12-01T00:00:00Z' }),
    { metadata: { id, studio: 'Flow Yoga', email: 'ana@flow.test', ref: 'sam', stage: 'building', created_at: '2026-12-01T00:00:00Z' } });
  let d = (await (await call('/api/partner/' + pt.token)).json()).partner;
  assert.deepEqual([d.totals.earned, d.totals.owed, d.totals.expected], [190, 190, 190]);
  d = (await (await admin('partners/sam', { action: 'payout', amount: 190, note: 'December' })).json()).partner;
  assert.deepEqual([d.totals.paid, d.totals.owed], [190, 0]);
  assert.equal(d.payouts[0].note, 'December');
});

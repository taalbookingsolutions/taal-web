/**
 * Messages between a studio and taal, and a log of every email sent to them: one thread per email address, so it
 * runs from the first demo to live. They write on their taal page; you write in /admin.html. Each side is emailed
 * when the other writes.
 *
 * Kept in ENQUIRIES for a year: msg:<email> [{ at, from: 'them' | 'taal', text }], elog:<email> [{ at, subject }].
 *
 * GET  /api/admin/thread?email=      the messages and the emails sent          (Bearer ADMIN_KEY)
 * POST /api/admin/thread             { email, text, link }  write to them
 */
import { journeyToken } from './journey.js';
import { frame, button, esc, sendEmail } from './mail.js';

const YEAR = 365 * 86400;
const norm = (e) => String(e || '').trim().toLowerCase();

export async function messagesFor(env, email) {
  return env.ENQUIRIES ? JSON.parse((await env.ENQUIRIES.get(`msg:${norm(email)}`)) || '[]') : [];
}

export async function addMessage(env, email, from, text) {
  const list = await messagesFor(env, email);
  const m = { at: new Date().toISOString(), from, text: String(text).trim().slice(0, 3000) };
  list.push(m);
  await env.ENQUIRIES.put(`msg:${norm(email)}`, JSON.stringify(list.slice(-300)), { expirationTtl: YEAR });
  return list;
}

/** Called by sendEmail for every email that goes to a studio (not the ones to you). */
export async function logEmail(env, to, subject) {
  if (!env.ENQUIRIES || !to || norm(to) === norm(env.CONTACT_EMAIL)) return;
  const key = `elog:${norm(to)}`;
  const list = JSON.parse((await env.ENQUIRIES.get(key)) || '[]');
  list.push({ at: new Date().toISOString(), subject: String(subject || '').slice(0, 200) });
  await env.ENQUIRIES.put(key, JSON.stringify(list.slice(-300)), { expirationTtl: YEAR });
}

export async function emailsFor(env, email) {
  return env.ENQUIRIES ? JSON.parse((await env.ENQUIRIES.get(`elog:${norm(email)}`)) || '[]') : [];
}

/** A few messages a day from one studio at most, so the thread can't be used to flood your inbox. */
export async function underLimit(env, email) {
  const key = `msgrl:${norm(email)}:${new Date().toISOString().slice(0, 10)}`;
  const n = Number(await env.ENQUIRIES.get(key)) || 0;
  if (n >= 30) return false;
  await env.ENQUIRIES.put(key, String(n + 1), { expirationTtl: 90000 });
  return true;
}


export async function threadRoutes(request, env, url) {
  if (url.pathname !== '/api/admin/thread') return null;
  if (!admin(request, env)) return json({ error: 'Not signed in' }, 401);
  if (request.method === 'GET') {
    const email = url.searchParams.get('email') || '';
    return json({ messages: await messagesFor(env, email), emails: await emailsFor(env, email) });
  }
  if (request.method !== 'POST') return json({ error: 'Not found' }, 404);
  const b = await request.json().catch(() => ({}));
  const email = norm(b.email);
  const text = String(b.text || '').trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return json({ error: 'No email address for them.' }, 400);
  if (!text) return json({ error: 'Write your message first.' }, 400);
  const site = (env.PUBLIC_URL || 'https://taal.solutions').replace(/\/$/, '');
  const jt = await journeyToken(env, email);
  const page = /^https:\/\/[^\s]+\/client\/[a-f0-9]{32}$/.test(String(b.page || '')) ? String(b.page) : jt ? `${site}/client/${jt}` : '';
  const messages = await addMessage(env, email, 'taal', text);
  const first = String(b.name || '').split(' ')[0] || 'there';
  const html = frame(env, `<p style="margin:0 0 16px">Hi ${esc(first)},</p>
<div style="margin:0 0 20px;padding:14px 16px;border-left:3px solid #0F5C57;background:#F7F8F4;white-space:pre-wrap">${esc(text)}</div>
${page ? `<p style="margin:0 0 20px">${button(page, 'Reply on your taal page')}</p>` : ''}
<p style="margin:0;color:#55625F;font-size:14px">Or just reply to this email.</p>
<p style="margin:20px 0 0">Tim<br><span style="color:#55625F">Founder, taal</span></p>`);
  // To someone who isn't a client yet, a message you start is a follow-up: it carries the unsubscribe link. A reply to
  // something they wrote, or anything to a client, always goes.
  const replying = messages.length > 1 && messages[messages.length - 2].from === 'them';
  const client = b.client === true || !!(env.CLIENTS && jt && (await env.CLIENTS.get(`token:${jt}`)));
  await sendEmail(env, { to: email, replyTo: env.CONTACT_EMAIL, subject: 'A message from taal', html, marketing: !replying && !client, text: `Hi ${first},\n\n${text}\n\n${page ? `Reply on your taal page: ${page}\n` : ''}Or just reply to this email.\n\nTim\nFounder, taal` });
  return json({ ok: true, messages, emails: await emailsFor(env, email) });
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

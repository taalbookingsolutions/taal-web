/**
 * Every email taal sends to studios, in one look: paper background, the taal mark, a white card,
 * green buttons and a quiet footer. Sent through Resend (RESEND_API_KEY, EMAIL_FROM); without a key
 * nothing is sent and the call returns false.
 *
 * Emails to a studio's own members are not sent from here: they go from the studio's own Resend
 * account, in the studio's brand.
 */

export const C = { paper: '#F2F3EE', ink: '#13201E', mute: '#55625F', green: '#0F5C57', seal: '#A8382B', rule: '#D3DAD3', tint: '#E3E9E3' };
const FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif";

export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

/** The shared frame. `site` is the public address, for the logo; `preheader` is the line inboxes show. */
import { logEmail } from './messages.js';

export function layout(inner, { site = 'https://taal.solutions', preheader = '', company = '', address = '' } = {}) {
  const logo = `${site.replace(/\/$/, '')}/img/email-logo.png`;
  return `<!doctype html><html lang="en-GB"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>taal</title></head>
<body style="margin:0;background:${C.paper};font-family:${FONT};color:${C.ink};-webkit-text-size-adjust:100%">
${preheader ? `<div style="display:none;max-height:0;overflow:hidden;opacity:0">${esc(preheader)}</div>` : ''}
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${C.paper}"><tr><td align="center" style="padding:28px 14px 36px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:580px">
<tr><td style="padding:0 6px 16px"><img src="${esc(logo)}" width="84" height="28" alt="taal" style="display:block;border:0;width:84px;height:28px"></td></tr>
<tr><td style="background:#ffffff;border-radius:22px;padding:36px 32px 32px;font-size:16px;line-height:1.6;border-top:4px solid ${C.green}">
${inner}
</td></tr>
<tr><td style="padding:20px 6px 0;font-size:12px;line-height:1.6;color:${C.mute}">
taal: your own booking app, in your brand, that you own.<br>
Studio software made in London. <a href="${esc(site)}" style="color:${C.mute}">taal.solutions</a>${company ? `<br>${esc(company)}` : ''}${address ? `<br>${esc(address)}` : ''}<!--foot-->
</td></tr>
</table></td></tr></table></body></html>`;
}

export const button = (href, label, solid = true) =>
  `<a href="${esc(href)}" style="display:inline-block;padding:13px 24px;border-radius:999px;text-decoration:none;font-weight:600;font-size:16px;${solid ? `background:${C.green};color:#ffffff` : `color:${C.green};border:1.5px solid ${C.green}`}">${esc(label)}</a>`;

export const p = (html, extra = '') => `<p style="margin:0 0 16px;${extra}">${html}</p>`;
export const small = (html) => `<p style="margin:0 0 12px;color:${C.mute};font-size:14px">${html}</p>`;
export const heading = (text) => `<p style="margin:0 0 18px;font-size:24px;line-height:1.2;font-weight:700;letter-spacing:-0.01em">${esc(text)}</p>`;
export const sign = `<p style="margin:24px 0 0">Tim<br><span style="color:${C.mute}">Founder, taal</span></p>`;

/** A short list of steps, each with a tick or a number. */
export function steps(items) {
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:4px 0 22px">${items.map(([title, text], i) =>
    `<tr><td valign="top" style="width:30px;padding:8px 0"><span style="display:inline-block;width:22px;height:22px;border-radius:50%;background:${C.tint};color:${C.green};font-size:12px;font-weight:700;text-align:center;line-height:22px">${i + 1}</span></td>
<td style="padding:8px 0;font-size:15px;line-height:1.5"><b>${esc(title)}</b>${text ? `<br><span style="color:${C.mute}">${esc(text)}</span>` : ''}</td></tr>`).join('')}</table>`;
}

/** Label and value rows, for summaries and notes to you. */
export function rows(list) {
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 20px;border-top:1px solid ${C.rule}">${list.filter(([, v]) => v !== '' && v != null).map(([k, v]) =>
    `<tr><td valign="top" style="padding:9px 12px 9px 0;border-bottom:1px solid ${C.rule};color:${C.mute};font-size:14px;width:38%">${esc(k)}</td><td style="padding:9px 0;border-bottom:1px solid ${C.rule};font-size:15px">${esc(v)}</td></tr>`).join('')}</table>`;
}

export function frame(env, inner, preheader = '') {
  return layout(inner, { site: env.PUBLIC_URL || 'https://taal.solutions', preheader, company: env.COMPANY_LINE || env.COMPANY_NAME || '', address: env.BUSINESS_ADDRESS || '' });
}

/* ---------- Unsubscribing ----------
 * Follow-ups after a call or a demo are marked `marketing`: they carry an unsubscribe link and the
 * List-Unsubscribe headers mail apps use for their own button, and are never sent to anyone who
 * unsubscribed (kept in ENQUIRIES as unsub:<email>). Agreements, invoices and build emails always go.
 */
const norm = (e) => String(e || '').trim().toLowerCase();
const b64 = (s) => btoa(unescape(encodeURIComponent(s))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64 = (s) => decodeURIComponent(escape(atob(String(s).replace(/-/g, '+').replace(/_/g, '/'))));

async function unsubSig(env, email) {
  if (!env.ADMIN_KEY || env.ADMIN_KEY.length < 16) return '';
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(`${env.ADMIN_KEY}:unsub`), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', k, new TextEncoder().encode(norm(email)));
  return [...new Uint8Array(sig)].slice(0, 16).map((b) => b.toString(16).padStart(2, '0')).join('');
}

export async function unsubscribeLink(env, email) {
  const sig = await unsubSig(env, email);
  return sig ? `${(env.PUBLIC_URL || 'https://taal.solutions').replace(/\/$/, '')}/unsubscribe?e=${b64(norm(email))}&s=${sig}` : '';
}

export async function isUnsubscribed(env, email) {
  return !!(env.ENQUIRIES && (await env.ENQUIRIES.get(`unsub:${norm(email)}`)));
}

function unsubPage(title, body) {
  return new Response(`<!doctype html><html lang="en-GB"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${esc(title)}</title>
<style>body{margin:0;background:${C.paper};color:${C.ink};font-family:${FONT}}main{max-width:460px;margin:12vh auto;background:#fff;border-radius:22px;padding:32px;border-top:4px solid ${C.green}}h1{font-size:22px;margin:0 0 10px}p{line-height:1.6;color:${C.mute}}button{background:${C.green};color:#fff;border:0;border-radius:999px;padding:13px 24px;font-size:16px;font-weight:600;cursor:pointer}</style></head>
<body><main>${body}</main></body></html>`, { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'referrer-policy': 'no-referrer', 'x-robots-tag': 'noindex' } });
}

/** taal.solutions/unsubscribe: opening it shows a button; the button and mail apps' one-click both post. */
export async function unsubscribe(request, env, url) {
  let email = '';
  try { email = norm(unb64(url.searchParams.get('e') || '')); } catch { email = ''; }
  const want = email ? await unsubSig(env, email) : '';
  if (!want || want !== (url.searchParams.get('s') || '')) {
    return unsubPage('Link not recognised', `<h1>That link has expired</h1><p>Reply to any email from taal and we'll stop writing.</p>`);
  }
  if (request.method === 'POST') {
    await env.ENQUIRIES.put(`unsub:${email}`, new Date().toISOString());
    return unsubPage('Unsubscribed', `<h1>Done</h1><p>No more follow-up emails to ${esc(email)}. If you've signed up with us, you'll still get emails about your agreement, invoices and build.</p>`);
  }
  return unsubPage('Unsubscribe', `<h1>Stop follow-up emails?</h1><p>We'll stop sending follow-ups to ${esc(email)}.</p><form method="post"><button type="submit">Unsubscribe</button></form>`);
}

export async function sendEmail(env, { to, subject, html, text, replyTo, attachments, marketing = false }) {
  // The example client (and anyone at the reserved example.com) is never emailed; it still shows in their email log.
  if (/@example\.com$/i.test(String(to || '').trim())) { await logEmail(env, to, subject).catch(() => {}); return true; }
  if (!env.RESEND_API_KEY || !env.EMAIL_FROM) {
    console.log(`[email not sent: no key] to=${to} subject="${subject}"`);
    return false;
  }
  let headers;
  if (marketing) {
    if (await isUnsubscribed(env, to)) return false;
    const link = await unsubscribeLink(env, to);
    const mail = env.CONTACT_EMAIL && env.CONTACT_EMAIL.includes('@') ? env.CONTACT_EMAIL : '';
    const list = [link && `<${link}>`, mail && `<mailto:${mail}?subject=unsubscribe>`].filter(Boolean);
    if (list.length) headers = { 'List-Unsubscribe': list.join(', '), ...(link ? { 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' } : {}) };
    const foot = link
      ? `<br><a href="${esc(link)}" style="color:${C.mute}">Unsubscribe from follow-ups</a>`
      : mail ? `<br>To stop follow-ups, reply with "unsubscribe".` : '';
    html = String(html).replace('<!--foot-->', foot);
    text = `${text || ''}\n\n${link ? `Unsubscribe from follow-ups: ${link}` : 'To stop follow-ups, reply with "unsubscribe".'}`;
  }
  const where = [env.COMPANY_LINE || env.COMPANY_NAME, env.BUSINESS_ADDRESS].filter(Boolean).join(', ');
  if (where && text && !String(text).includes(where)) text = `${text}\n\n${where}`;
  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { authorization: `Bearer ${env.RESEND_API_KEY}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        from: env.EMAIL_FROM, to: [to], subject, html, text,
        reply_to: replyTo && replyTo.includes('@') ? replyTo : undefined,
        headers,
        attachments: attachments && attachments.length ? attachments : undefined,
      }),
    });
    if (!res.ok) console.error('resend', res.status, await res.text());
    // Every email to a studio goes in its history in admin (src/messages.js).
    if (res.ok) await logEmail(env, to, subject).catch(() => {});
    return res.ok;
  } catch (err) {
    console.error('resend', err);
    return false;
  }
}

/** A note to you (CONTACT_EMAIL), as label and value rows, with an optional button. */
export async function notify(env, subject, list, link) {
  if (!env.CONTACT_EMAIL || !env.CONTACT_EMAIL.includes('@')) return false;
  const shown = list.filter(([, v]) => v !== '' && v != null);
  return sendEmail(env, {
    to: env.CONTACT_EMAIL,
    subject,
    html: frame(env, heading(subject) + rows(shown) + (link ? `<p style="margin:0">${button(link[0], link[1])}</p>` : '')),
    text: shown.map(([k, v]) => `${k}: ${v}`).join('\n') + (link ? `\n\n${link[1]}: ${link[0]}` : ''),
  });
}

/** The overview PDF for this kind of business: the trainer and therapist one, or the studio one. */
export function overviewUrl(env, kind = '') {
  const site = (env.PUBLIC_URL || 'https://taal.solutions').replace(/\/$/, '');
  return ['trainer', 'therapist'].includes(kind) ? `${site}/taal-overview-solo.pdf` : env.DECK_URL || `${site}/taal-overview.pdf`;
}

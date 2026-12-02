# Compliance checklist

Every change to this project is checked against this list before it ships. The full reasoning, app store answers, DPIA template and Online Safety Act check are in the taal compliance pack (claude.ai/artifact/K88tbmgRPLJ37GY4zmeoBq).

- Nothing loads from another company's servers in a visitor's browser: no fonts, scripts, images, embeds or maps. If it must (like the Cal.com calendar), it waits for a click that says what's shared.
- No analytics, pixels, session recording or chat widgets. Counting stays on our own server.
- No IP address stored or passed on; rate limits use the one-way fingerprint. The one exception is the signing record on an agreement, kept as evidence with the signed copy for as long as the agreement lasts and six years after, as the privacy notice says.
- Every new email shows the postal address. Marketing, booking or message emails have the unsubscribe link and headers; legal notices can't be switched off.
- Any new paid plan or recurring charge shows how it renews, how to cancel and the cooling-off right before payment, and gets the reminder and cooling-off handling.
- Prices include VAT and every compulsory fee; nothing is added at checkout.
- Any new personal data is in the privacy notice, the app store answers and the data export and deletion.
- Health or other sensitive data needs its own consent tick, a way to delete it, and limited staff access.
- Under 18s: new features default to the most private setting; no marketing.
- Uploads ask the person to confirm they own the content or have permission.
- Anything that lets members see each other's content triggers an Online Safety Act review first.
- Automated accessibility audit passes (contrast, labels, names) on any new screen, at phone and desktop sizes.
- Copy follows house style: UK spelling, no long dashes, no comma before "and".

## Where each rule lives

- Visit counts with no cookies or scripts: `src/visits.js` (D1 `taal-visits`), admin Visits tab
- No injected analytics: `noTracking` in `src/worker.js`
- Email address, unsubscribe and headers on follow-ups: `src/mail.js` (`marketing: true`), route `/unsubscribe`
- Renewal terms in Stripe checkout and the portal: `renewalTerms` in `src/clients.js`
- Cal.com only after a click: `public/index.html` (call dialog). Calls booked in taal itself (CALL_MODE "taal") load nothing from anyone else: the times and the booking go through this site to taal's own booking app (`src/demos.js`), whose data stays apart from the demos.
- IP fingerprint for rate limits: `limit` in `src/demos.js`
- The signing record's IP address, the one exception: `signIt` in `src/clients.js`, shown only in the audit line of the agreement page; privacy notice section on becoming a client
- Upload rights and the copyright clause: `public/client.html`, `public/demo.html`, `src/agreement.js`
- Business name and address: `COMPANY_NAME` and `BUSINESS_ADDRESS` in `wrangler.jsonc`
- Sales partners see only the studios that came through their own link, and nothing a studio asked to keep from them (`partner_hidden`): `src/partners.js`, explained under Sales partners in `public/privacy.html`. Prospect lists ask the partner to confirm the details are theirs to share.
- Member exports are checked in the studio's own browser before upload (`public/js/member-check.js`): health columns and anything like card, bank or login details are left out and never sent; the studio can leave out other columns too.
- Someone's own data, as a download or deleted, from their lead in admin (`person` in `src/clients.js`): leads, journey page, overview, messages and email log; an unsubscribe and a client's contract records are kept.
- Brand colours on studio pages and overviews are darkened until white text on them, and them as text, pass WCAG AA (`public/js/brand-theme.js`, `shades` in `src/overview.js`).
- Savings in the tailored overview only show when real, count the care plan and leave card fees out of both sides (`savings` in `src/overview.js`).

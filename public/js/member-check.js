/*
 * A studio's member export, checked in their own browser before anything is sent: which columns we found, how many
 * members, and any rows to look at (no email, an email that can't be right, the same email twice, a date we can't
 * read). Columns about health, and anything like a card, bank or password, are left out of what's sent; the studio
 * can choose to leave out others. What's sent is a tidy CSV of just the columns kept.
 * Excel files are read with /js/xlsx.mjs, the same reader the server uses (src/xlsx.js).
 */
(function () {
  const FIELDS = [
    ['first_name', 'First name', /^(first|fore|given)\s*name|^first$/i],
    ['last_name', 'Last name', /^(last|sur|family)\s*name|^surname$/i],
    ['name', 'Full name', /^(full\s*)?name$|^member(\s*name)?$|^client(\s*name)?$|^customer(\s*name)?$/i],
    ['email', 'Email', /e-?mail/i],
    ['phone', 'Phone', /phone|mobile|tel/i],
    ['marketing', 'Marketing opt-in', /marketing|opt.?in|newsletter|consent/i],
    ['member_until', 'Paid until', /paid.?(up|until|to)|expir|renew|next.?(payment|billing)|end.?date/i],
    ['plan', 'Membership', /^(plan|tier|package|contract)(\s*name)?$|^membership(\s*(type|name|plan|level))?$/i],
    ['credits', 'Credits left', /credits?|sessions?\s*(left|remaining)|classes?\s*(left|remaining)|remaining|balance/i],
    ['credits_until', 'Credits expire', /credits?.*(expir|until|end)|(expir|valid).*credit/i],
    ['joined', 'Joined', /join|start|since|created|sign.?up/i],
    ['dob', 'Date of birth', /birth|dob|d\.o\.b/i],
    ['notes', 'Notes', /note|comment/i],
  ];
  // Never sent: health details need the member's own consent in the new app, and card, bank and login details
  // must not move at all.
  const HEALTH = /health|medical|injur|condition|allerg|medicat|pregnan|disab|\bgp\b|doctor|par-?q|illness|surgery|emergency.?contact/i;
  const SECRET = /password|passcode|\bpin\b|card.?(number|no)|\bcvv|cvc|iban|sort.?code|account.?(number|no)|bank/i;
  const DATE_FIELDS = new Set(['member_until', 'credits_until', 'joined', 'dob']);
  const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

  async function read(file) {
    const buf = new Uint8Array(await file.arrayBuffer());
    let text;
    if (buf[0] === 0x50 && buf[1] === 0x4b) {
      const x = await import('/js/xlsx.mjs');
      text = await x.xlsxToCsv(buf);
    } else if (/\.xls$/i.test(file.name)) {
      throw new Error('That is an old Excel file (.xls). Open it in Excel and save it as .xlsx or CSV, then choose it again.');
    } else text = new TextDecoder().decode(buf).replace(/^﻿/, '');
    return parse(text);
  }

  function parse(text) {
    const first = text.split(/\r?\n/, 1)[0] || '';
    const sep = first.includes('\t') ? '\t' : (first.split(';').length > first.split(',').length ? ';' : ',');
    const rows = []; let row = [], cur = '', q = false;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (q) { if (ch === '"' && text[i + 1] === '"') { cur += '"'; i++; } else if (ch === '"') q = false; else cur += ch; continue; }
      if (ch === '"') q = true;
      else if (ch === sep) { row.push(cur); cur = ''; }
      else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(cur); cur = ''; if (row.some((v) => v.trim())) rows.push(row); row = []; }
      else cur += ch;
    }
    row.push(cur); if (row.some((v) => v.trim())) rows.push(row);
    return rows;
  }

  function okDate(v) {
    const s = String(v || '').trim();
    if (!s) return true;
    return /^\d{4}-\d{2}-\d{2}/.test(s) || /^\d{1,2}[\/.-]\d{1,2}[\/.-]\d{2,4}$/.test(s) || !isNaN(Date.parse(s));
  }

  function analyse(rows) {
    if (rows.length < 2) return { error: "We couldn't find any members in that file. Check it has a header row and one member a line." };
    const head = rows[0].map((h) => String(h || '').trim());
    const body = rows.slice(1);
    const used = new Set();
    const cols = head.map((h, i) => {
      const sample = body.slice(0, 50).map((r) => String(r[i] ?? '').trim()).filter(Boolean);
      let field = null;
      for (const [k, label, re] of FIELDS) if (!used.has(k) && re.test(h)) { field = [k, label]; used.add(k); break; }
      if (!field && !used.has('email') && sample.length && sample.filter((v) => EMAIL.test(v)).length / sample.length > 0.8) { field = ['email', 'Email']; used.add('email'); }
      const secret = SECRET.test(h), health = !secret && HEALTH.test(h), empty = !sample.length;
      return { i, header: h || `Column ${i + 1}`, field: field && field[0], label: field ? field[1] : '', secret, health, empty, keep: !secret && !health && !empty, sample: sample.slice(0, 2) };
    });
    const ci = (k) => cols.findIndex((c) => c.field === k);
    const e = ci('email');
    const issues = [];
    const seen = new Map();
    let members = 0;
    body.forEach((r, n) => {
      const line = n + 2;
      members++;
      const who = [r[ci('first_name')], r[ci('last_name')], r[ci('name')]].filter((x) => x && String(x).trim()).join(' ') || `Row ${line}`;
      const email = e >= 0 ? String(r[e] || '').trim().toLowerCase() : '';
      if (e >= 0) {
        if (!email) issues.push({ line, who, what: 'No email address: they can be added, but not invited' });
        else if (!EMAIL.test(email)) issues.push({ line, who, what: `"${email}" doesn't look like an email address` });
        else if (seen.has(email)) issues.push({ line, who, what: `Same email as row ${seen.get(email)}` });
        else seen.set(email, line);
      }
      cols.filter((c) => c.keep && DATE_FIELDS.has(c.field)).forEach((c) => { if (!okDate(r[c.i])) issues.push({ line, who, what: `${c.label} "${String(r[c.i]).trim()}" isn't a date we can read` }); });
    });
    const named = ci('name') >= 0 || ci('first_name') >= 0 || ci('last_name') >= 0;
    const warnings = [];
    if (e < 0) warnings.push("We couldn't find an email column. Members need an email address to sign in, so check the export includes it.");
    if (!named) warnings.push("We couldn't find a name column.");
    return { cols, members, issues, warnings, withEmail: seen.size };
  }

  function toCsv(rows, cols) {
    const keep = cols.filter((c) => c.keep);
    const cell = (v) => { const s = String(v ?? '').trim(); return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
    const e = keep.findIndex((c) => c.field === 'email');
    const out = [keep.map((c) => cell(c.header)).join(',')];
    rows.slice(1).forEach((r) => out.push(keep.map((c, j) => cell(j === e ? String(r[c.i] ?? '').trim().toLowerCase() : r[c.i])).join(',')));
    return out.join('\n');
  }

  window.memberCheck = { read, parse, analyse, toCsv };
})();

// The member export check that runs in the studio's browser before anything is sent (public/js/member-check.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const box = { window: {}, TextDecoder };
vm.runInNewContext(readFileSync(new URL('../public/js/member-check.js', import.meta.url), 'utf8'), box);
const { parse, analyse, toCsv } = box.window.memberCheck;

test('the browser reads Excel with the same reader as the server', () => {
  assert.equal(readFileSync(new URL('../public/js/xlsx.mjs', import.meta.url), 'utf8'), readFileSync(new URL('../src/xlsx.js', import.meta.url), 'utf8'));
});

test('health, card and bank columns are never sent, and problem rows are listed', () => {
  const rows = parse('Name;E-mail;Injuries;Sort code;Expiry date\nAna Ruiz;ANA@x.co.uk;knee;12-34-56;2027-01-05\nBen;ana@x.co.uk;;;soon\n;;;;\nCara;cara@x;;;\n');
  const a = JSON.parse(JSON.stringify(analyse(rows)));
  assert.equal(a.members, 3);
  assert.deepEqual(a.cols.map((c) => [c.header, c.field, c.keep]), [['Name', 'name', true], ['E-mail', 'email', true], ['Injuries', null, false], ['Sort code', null, false], ['Expiry date', 'member_until', true]]);
  assert.deepEqual(a.issues.map((x) => x.line), [3, 3, 4]);
  const csv = toCsv(rows, a.cols);
  assert.equal(csv.split('\n')[0], 'Name,E-mail,Expiry date');
  assert.equal(csv.split('\n')[1], 'Ana Ruiz,ana@x.co.uk,2027-01-05');
  assert.doesNotMatch(csv, /knee|12-34-56/);
});

// Generates docs/API.md from the NestJS controller decorators (run: node scripts/gen-api-docs.mjs).
import fs from 'node:fs';
import path from 'node:path';
const dir = 'apps/api/src/modules';
const out = ['# GAMBER API reference', '', 'Base URL: `/api`. JSON in/out. Authentication: `gamber_session` httpOnly cookie (web) or `Authorization: Bearer <token>` (mobile, token returned by login when header `x-client: mobile` is sent).', 'Cookie-authenticated writes must send `X-Requested-With: gamber` (CSRF protection). Money is integer minor units (cents) with a currency code; percentages are basis points (500 = 5%).', '', 'Legend: 🌐 public · 🔑 signed-in user · 🛡 platform permission required · 🏪 business permission checked in handler.', ''];
for (const f of fs.readdirSync(dir).filter((f) => f.endsWith('.ts')).sort()) {
  const src = fs.readFileSync(path.join(dir, f), 'utf8');
  const routes = [];
  const re = /((?:@(?:Public|Perms|Throttle|HttpCode|AllowMfaPending|UseInterceptors|Sse)\([^)]*\)\s*)*)@(Get|Post|Put|Patch|Delete)\('([^']*)'\)((?:\s*@\w+\([^)]*\))*)\s*(?:async\s+)?(\w+)\(/g;
  let m;
  while ((m = re.exec(src))) {
    const deco = m[1] + m[4];
    const perms = /@Perms\(([^)]*)\)/.exec(deco)?.[1].replace(/'/g, '');
    const access = /@Public/.test(deco) ? '🌐' : perms ? `🛡 ${perms}` : /assert(Business|Hospital|Hotel)Access|assertHospital|assertHotel/.test(src.slice(m.index, m.index + 600)) ? '🏪' : '🔑';
    routes.push(`| ${m[2].toUpperCase()} | \`/api/${m[3]}\` | ${access} | ${m[5]}${/@Sse/.test(deco) ? ' (SSE stream)' : ''}${/UseInterceptors/.test(deco) ? ' (multipart file upload)' : ''} |`);
  }
  if (!routes.length) continue;
  out.push(`## ${f.replace('.ts', '')}`, '', '| Method | Path | Access | Handler |', '|---|---|---|---|', ...routes, '');
}
fs.writeFileSync('docs/API.md', out.join('\n'));
console.log(`Wrote docs/API.md (${out.filter((l) => l.startsWith('| ') && !l.startsWith('| Method')).length} endpoints)`);

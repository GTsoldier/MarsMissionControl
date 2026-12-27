// Checks the translations: node tools/check-languages.mjs [--list]
// Every text of the interface must be in every dictionary, with the same {names} and <b> tags, and nothing left over.
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';

const root = new URL('../', import.meta.url), texts = new Set();
const files = (dir) => readdirSync(new URL(dir, root)).filter((f) => /\.jsx?$/.test(f)).map((f) => dir + f);
// Literals given to t() or say(), also as the branches of a condition.
for (const file of [...files('src/ui/'), ...files('src/core/'), ...files('src/scene/'), ...files('src/vision/')]) {
  const code = readFileSync(new URL(file, root), 'utf8');
  for (const [, call] of code.matchAll(/\b(?:t|say)\(((?:[^()']|'(?:[^'\\]|\\.)*'|\([^()]*\))*)\)/g)) {
    const first = call.split(/, \{(?=[^']*$)/)[0];
    for (const [, text] of first.matchAll(/'((?:[^'\\]|\\.)*)'/g)) if (!/^(rear|hazcam|relay|0)$/.test(text)) texts.add(text);
  }
  for (const [, text] of code.matchAll(/loading\([\d.]+, '([^']+)'\)/g)) texts.add(text);
}
for (const [, text] of readFileSync(new URL('src/main.js', root), 'utf8').matchAll(/loading\([\d.]+, '([^']+)'\)/g)) texts.add(text);
for (const [, text] of readFileSync(new URL('index.html', root), 'utf8').matchAll(/data-t>([^<]+)</g)) texts.add(text);
// Tables of texts translated where they are shown.
const format = await import(new URL('src/ui/format.js', root)), { MISSIONS } = await import(new URL('src/game/missions.js', root));
const walk = (v, skip = []) => { if (typeof v === 'string') texts.add(v); else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) if (!skip.includes(k)) walk(x, skip); };
for (const v of Object.values(format)) if (typeof v === 'object') walk(v);
walk(MISSIONS, ['photo']);

if (process.argv.includes('--list')) writeFileSync(1, [...texts].join('\n') + '\n');
let wrong = 0;
const marks = (s) => (s.match(/\{\w+\}|<\/?b>/g) ?? []).sort().join(' ');
for (const code of ['es', 'it', 'de', 'fr']) {
  const { [code]: words } = await import(new URL(`src/i18n/${code}.js`, root));
  const say = (what, text) => { wrong++; console.log(`${code}  ${what}: ${text}`); };
  for (const text of texts) if (!Object.hasOwn(words, text)) say('missing', text);
  for (const [text, other] of Object.entries(words)) {
    if (!texts.has(text)) say('not used', text);
    if (marks(text) !== marks(other)) say('different marks', text);
  }
}
if (!process.argv.includes('--list')) console.log(wrong ? `${wrong} problems` : `${texts.size} texts, all translated`);
process.exitCode = wrong ? 1 : 0;

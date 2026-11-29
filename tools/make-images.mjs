// Builds images/demo.png (3 panels) and images/icon.png with headless Edge.
// The comment text in the demo is produced by Doxquill's own formatter and sync code,
// so the picture always shows real output.
import { writeFileSync, existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const { parseDeclaration } = require('../src/cparse');
const { build } = require('../src/format');
const { syncComment } = require('../src/sync');
// puppeteer-core is borrowed from the sibling imgform project (dev-only tool).
const puppeteer = (await import(pathToFileURL(require.resolve('puppeteer-core', { paths: [root, join(root, '../imgform')] })).href)).default;

const edge = ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe'].find(existsSync);

// ---------- real output ----------
const decl1 = ['template <typename T>', 'T clamp(T value, T lo, T hi);'];
const generated = build(parseDeclaration(decl1, 0), {});

const before = [
  '/**',
  ' * @brief Limit a value to a range.',
  ' *',
  ' * @tparam T Any ordered type.',
  ' * @param value The input.',
  ' * @param lo Smallest allowed value.',
  ' * @param hi Largest allowed value.',
  ' * @return T The limited value.',
  ' */',
  'template <typename T>',
  'T clamp(T value, T lo, T hi, bool wrap);',
];
const r = syncComment(before, parseDeclaration(before, 9), {});
if (!r?.changed || !r.added.includes('wrap')) throw new Error('sync demo did not add wrap');
const after = [...before.slice(0, r.start), ...r.lines, ...before.slice(r.end + 1)];

// ---------- tiny C++ highlighter ----------
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
function code(line) {
  if (/^\s*(\/\*\*|\*)/.test(line)) {
    return `<span class="c">${esc(line).replace(/(@t?param)(\s+\w+)?|(@\w+)/, (m, tag, name, other) => (other ? `<span class="tag">${other}</span>` : `<span class="tag">${tag}</span>${name ? `<span class="pn">${name}</span>` : ''}`))}</span>`;
  }
  return esc(line)
    .replace(/\b(template|typename|bool|int)\b/g, '<span class="kw">$1</span>')
    .replace(/\b(clamp)\b/g, '<span class="fn">$1</span>')
    .replace(/\b(T)\b/g, '<span class="ty">$1</span>');
}
const block = (lines, mark = () => '') => lines.map((l, i) => `<div class="ln ${mark(l, i)}">${code(l) || '&nbsp;'}</div>`).join('');

const panel1 = `<div class="ln"><span class="c">/**</span><span class="cur"></span></div>${block(decl1)}`;
const panel2 = block([...generated, ...decl1], (l, i) => (i < generated.length ? 'new' : ''));
const panel3 = block(after, (l) => (/@param wrap/.test(l) ? 'add' : /bool wrap/.test(l) ? 'chg' : ''));

const html = `<!doctype html><meta charset="utf-8"><style>
*{box-sizing:border-box;margin:0}
body{width:1200px;height:470px;background:#1e1e1e;font-family:"Segoe UI",system-ui,sans-serif;display:flex}
.p{flex:1;padding:26px 22px;border-right:1px solid #333;display:flex;flex-direction:column}
.p:last-child{border:0}
h2{color:#fff;font-size:21px;font-weight:600;line-height:1.25;margin-bottom:6px}
h2 b{color:#ff8a4c;font-weight:700}
p{color:#9da5b4;font-size:14.5px;margin-bottom:22px;min-height:38px}
.code{font-family:Consolas,"Cascadia Mono",monospace;font-size:16.5px;line-height:1.5;color:#d4d4d4}
.ln{white-space:pre;padding:0 6px;border-radius:3px}
.c{color:#6a9955}.tag{color:#569cd6}.pn{color:#9cdcfe}.kw{color:#569cd6}.fn{color:#dcdcaa}.ty{color:#4ec9b0}
.new{background:rgba(255,138,76,.10)}
.add{background:rgba(80,200,120,.22);outline:1px solid rgba(80,200,120,.5)}
.chg{background:rgba(255,255,255,.06)}
.cur{display:inline-block;width:2px;height:18px;background:#fff;vertical-align:-3px;margin-left:1px}
.key{display:inline-block;border:1px solid #666;border-bottom-width:3px;border-radius:5px;padding:1px 7px;color:#fff;font-size:13px;margin-left:8px;vertical-align:2px}
</style>
<div class="p"><h2><b>1</b>&nbsp; Type <b>/**</b> above a function<span class="key">Enter</span></h2><p>Works on functions, methods, templates, macros, classes and file headers.</p><div class="code">${panel1}</div></div>
<div class="p"><h2><b>2</b>&nbsp; The Doxygen comment is written</h2><p>@brief, @tparam, @param, @return — Tab moves through the blanks.</p><div class="code">${panel2}</div></div>
<div class="p"><h2><b>3</b>&nbsp; Change the signature later?</h2><p>One click adds <b style="color:#7ee2a0">@param wrap</b>. What you wrote stays as it is.</p><div class="code">${panel3}</div></div>`;

const iconHtml = (glyph) => `<!doctype html><meta charset="utf-8"><style>
*{margin:0}body{width:256px;height:256px;background:transparent}
.bg{position:absolute;inset:0;border-radius:56px;background:#105e5c}
.page{position:absolute;left:46px;top:40px;width:130px;height:172px;border-radius:14px;background:#fff}
.g{position:absolute;left:46px;top:62px;width:130px;text-align:center;font:800 54px/1 Consolas,"Cascadia Mono",monospace;color:#105e5c;letter-spacing:-3px}
.l{position:absolute;left:70px;height:9px;border-radius:5px;background:#96a6cc}
svg{position:absolute;inset:0}
</style><div class="bg"></div><div class="page"></div><div class="g">${glyph}</div>
<div class="l" style="top:140px;width:62px"></div><div class="l" style="top:166px;width:40px"></div>
<svg viewBox="0 0 256 256"><line x1="222" y1="36" x2="130" y2="160" stroke="#ff8a4c" stroke-width="26" stroke-linecap="round"/><line x1="130" y1="160" x2="114" y2="186" stroke="#ff8a4c" stroke-width="12" stroke-linecap="round"/></svg>`;

const browser = await puppeteer.launch({ executablePath: edge, headless: true });
try {
  const page = await browser.newPage();
  await page.setViewport({ width: 1200, height: 470, deviceScaleFactor: 2 });
  await page.setContent(html);
  writeFileSync(join(root, 'images/demo.png'), await page.screenshot({ type: 'png' }));
  await page.setViewport({ width: 256, height: 256, deviceScaleFactor: 1 });
  await page.setContent(iconHtml('/**'));
  writeFileSync(join(root, 'images/icon.png'), await page.screenshot({ type: 'png', omitBackground: true }));
} finally {
  await browser.close();
}
console.log('wrote images/demo.png and images/icon.png');

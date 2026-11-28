// Doxquill: Doxygen comments for C, C++ and CUDA. A maintained successor to "Doxygen Documentation
// Generator" (doxdocgen): same trigger (type /** and press Enter), same output, and it reads your
// existing doxdocgen.* settings. New: keeps comments in sync when parameters change.
// Free: generate, file headers, update one comment. Pro: AI descriptions (own key or local Ollama),
// update a whole file, workspace report of missing and out-of-date comments.
'use strict';

const vscode = require('vscode');
const path = require('path');
const cparse = require('./cparse');
const format = require('./format');
const sync = require('./sync');
const ai = require('./ai');
const { makeLicense, isConfigured } = require('./license');
const { BUY_URL, PRICE_LABEL } = require('./config');

const t = (msg, ...args) => vscode.l10n.t(msg, ...args);
const LANGS = ['c', 'cpp', 'cuda', 'cuda-cpp'];
const SELECTOR = LANGS.map((language) => ({ language }));
const SECRET = 'doxquill.anthropicKey';

// ---------- settings: doxquill.* wins, then the user's doxdocgen.* settings, then doxdocgen's defaults ----------
const MAP = {
  firstLine: 'c.firstLine', commentPrefix: 'c.commentPrefix', lastLine: 'c.lastLine', triggerSequence: 'c.triggerSequence',
  setterText: 'c.setterText', getterText: 'c.getterText', factoryMethodText: 'c.factoryMethodText',
  tparamTemplate: 'cpp.tparamTemplate', ctorText: 'cpp.ctorText', dtorText: 'cpp.dtorText',
  briefTemplate: 'generic.briefTemplate', paramTemplate: 'generic.paramTemplate', returnTemplate: 'generic.returnTemplate',
  includeTypeAtReturn: 'generic.includeTypeAtReturn', boolReturnsTrueFalse: 'generic.boolReturnsTrueFalse',
  generateSmartText: 'generic.generateSmartText', splitCasingSmartText: 'generic.splitCasingSmartText',
  order: 'generic.order', customTags: 'generic.customTags', authorName: 'generic.authorName', authorEmail: 'generic.authorEmail',
  authorTag: 'generic.authorTag', dateTemplate: 'generic.dateTemplate', dateFormat: 'generic.dateFormat',
  fileTemplate: 'file.fileTemplate', copyrightTag: 'file.copyrightTag', versionTag: 'file.versionTag',
  fileCustomTag: 'file.customTag', fileOrder: 'file.fileOrder',
};

function userValue(section, key) {
  const i = vscode.workspace.getConfiguration(section).inspect(key);
  if (!i) return undefined;
  return i.workspaceFolderValue ?? i.workspaceValue ?? i.globalValue;
}

function opts() {
  const o = { triggerSequence: '/**' };
  for (const [k, key] of Object.entries(MAP)) {
    const v = userValue('doxquill', key) ?? userValue('doxdocgen', key);
    if (v !== undefined) o[k] = v;
  }
  const c = vscode.workspace.getConfiguration('doxquill');
  if (c.get('tagStyle', '@') === '\\') {
    for (const k of ['briefTemplate', 'paramTemplate', 'tparamTemplate', 'returnTemplate']) {
      if (o[k] === undefined) o[k] = format.DEFAULTS[k].replace(/^@/, '\\');
    }
  }
  o.removeStale = c.get('sync.removeStaleEntries', 'ask');
  o.onEnter = c.get('generateOnEnter', true);
  o.provider = c.get('ai.provider', 'anthropic');
  o.model = c.get('ai.anthropicModel', 'claude-opus-5-5');
  o.ollamaUrl = c.get('ai.ollamaUrl', 'http://localhost:11434');
  o.ollamaModel = c.get('ai.ollamaModel', 'llama3.1');
  return o;
}

const linesOf = (doc) => doc.getText().split(/\r?\n/);
const indentOf = (s) => (/^\s*/.exec(s) || [''])[0];

function cEditor() {
  const ed = vscode.window.activeTextEditor;
  if (!ed || !LANGS.includes(ed.document.languageId)) {
    vscode.window.showInformationMessage(t('Open a C or C++ file and put the cursor on a function.'));
    return null;
  }
  return ed;
}

// The declaration at the cursor: on its first line, inside a multi-line signature, or on the line above.
function declAt(lines, line) {
  const d = findDecl(lines, line);
  if (!d) return null;
  // Include "template <...>" lines above so @tparam entries are generated.
  const t0 = templateStart(lines, d.startLine);
  return t0 < d.startLine ? cparse.parseDeclaration(lines, t0) : d;
}

function findDecl(lines, line) {
  for (let s = line; s >= Math.max(0, line - 15); s--) {
    const d = cparse.parseDeclaration(lines, s);
    if (d && d.kind !== 'unknown' && d.startLine <= line + 1 && d.endLine >= line) return d;
    if (d && d.startLine === line + 1) return d;
  }
  const below = cparse.parseDeclaration(lines, line + 1);
  return below && below.kind !== 'unknown' && below.startLine <= line + 2 ? below : null;
}

// ---------- generate ----------
async function insertComment(ed, decl, o) {
  const lines = linesOf(ed.document);
  const ind = indentOf(lines[decl.startLine]);
  const at = templateStart(lines, decl.startLine);
  const snippet = format.build(decl, o, { snippet: true, indent: ind }).join('\n') + '\n';
  await ed.insertSnippet(new vscode.SnippetString(snippet), new vscode.Position(at, 0), { undoStopBefore: true, undoStopAfter: true, keepWhitespace: true });
}

// A comment goes above "template <...>" when the template header is on its own line.
function templateStart(lines, start) {
  let s = start;
  while (s - 1 >= 0 && /^\s*template\s*<.*>\s*$/.test(lines[s - 1])) s--;
  return s;
}

async function generate() {
  const ed = cEditor();
  if (!ed) return;
  const lines = linesOf(ed.document);
  const decl = declAt(lines, ed.selection.active.line);
  if (!decl) { vscode.window.showInformationMessage(t('Put the cursor on a function, class or macro (or the line right above it).')); return; }
  if (sync.readBlock(lines, decl.startLine)) return syncOne(decl.startLine);
  await insertComment(ed, decl, opts());
}

// Typing the trigger (/**) and pressing Enter expands the comment, like doxdocgen.
function onEnter(e) {
  const ed = vscode.window.activeTextEditor;
  if (!ed || e.document !== ed.document || !LANGS.includes(e.document.languageId) || e.reason) return;
  if (e.contentChanges.length !== 1) return;
  const ch = e.contentChanges[0];
  if (!/^\r?\n/.test(ch.text) || ch.rangeLength !== 0) return;
  const o = opts();
  if (!o.onEnter) return;
  const L = ch.range.start.line;
  const doc = e.document;
  if (doc.lineAt(L).text.trim() !== o.triggerSequence) return;
  // What the editor added after Enter: an empty line or " * ", and maybe the " */" that the C/C++
  // language settings auto-close when "/**" is typed (then Enter leaves "/**" + " */").
  let end = L + 1;
  if (end >= doc.lineCount) return;
  const next = doc.lineAt(end).text.trim();
  if (!['', '*', '*/'].includes(next)) return;
  if (next !== '*/' && end + 1 < doc.lineCount && doc.lineAt(end + 1).text.trim() === '*/') end++;
  const lines = linesOf(doc);
  const decl = cparse.parseDeclaration(lines, end + 1);
  const ind = indentOf(doc.lineAt(L).text);
  const range = new vscode.Range(L, 0, end, doc.lineAt(end).text.length);
  let content;
  const firstCode = lines.findIndex((l) => l.trim());
  if (L === firstCode && (!decl || decl.kind === 'unknown' || decl.startLine > end + 2)) {
    content = format.fileContentLines(path.basename(doc.fileName), o);
  } else if (decl && decl.kind !== 'unknown' && decl.startLine <= end + 2) {
    content = format.contentLines(decl, o);
  } else {
    content = format.contentLines({ kind: 'unknown', params: [], tparams: [] }, o);
  }
  const snippet = format.render(content, o, { snippet: true, indent: ind }).join('\n');
  setTimeout(() => ed.insertSnippet(new vscode.SnippetString(snippet), range, { undoStopBefore: false, undoStopAfter: true, keepWhitespace: true }), 0);
}

// ---------- sync ----------
function summarize(r) {
  const parts = [];
  if (r.added.length) parts.push(t('added {0}', r.added.join(', ')));
  if (r.renamed.length) parts.push(t('renamed {0}', r.renamed.map(([a, b]) => `${a} → ${b}`).join(', ')));
  if (r.removed.length) parts.push(t('removed {0}', r.removed.join(', ')));
  return parts.join(' · ');
}

function replaceBlock(e, doc, r) {
  e.replace(new vscode.Range(r.start, 0, r.end, doc.lineAt(r.end).text.length), r.lines.join('\n'));
}

async function syncOne(line) {
  const ed = cEditor();
  if (!ed) return;
  const lines = linesOf(ed.document);
  const decl = declAt(lines, typeof line === 'number' ? line : ed.selection.active.line);
  if (!decl) { vscode.window.showInformationMessage(t('Put the cursor on a function, class or macro (or the line right above it).')); return; }
  const o = opts();
  let r = sync.syncComment(lines, decl, { ...o, removeStale: o.removeStale === 'always' });
  if (!r) return insertComment(ed, decl, o);
  if (r.removed.length && o.removeStale === 'ask') {
    const remove = t('Remove');
    const keep = t('Keep');
    const pick = await vscode.window.showWarningMessage(t('{0} is documented but no longer in the declaration. Remove its entry? Your other text is kept either way.', r.removed.join(', ')), remove, keep);
    if (pick === remove) r = sync.syncComment(lines, decl, { ...o, removeStale: true });
  }
  if (!r.changed) { vscode.window.showInformationMessage(t('This comment already matches the declaration.')); return; }
  await ed.edit((e) => replaceBlock(e, ed.document, r));
  const s = summarize(r);
  vscode.window.setStatusBarMessage(s ? t('Doxquill: comment updated — {0}', s) : t('Doxquill: comment updated'), 6000);
}

// All declarations in a file (top-level scan; one per start line).
function allDecls(lines) {
  const out = [];
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (!l.trim() || /^\s*(\/\/|\/\*|\*|#\s*(include|if|endif|else|pragma|undef))/.test(l) || /^\s*[{}]\s*;?\s*$/.test(l) || /^\s*(public|private|protected)\s*:/.test(l)) continue;
    const d = cparse.parseDeclaration(lines, i);
    if (!d || d.startLine !== i || d.kind === 'unknown' || d.kind === 'variable') continue;
    out.push(d);
    i = d.endLine;
  }
  return out;
}

const codeActions = {
  provideCodeActions(doc, range) {
    const lines = linesOf(doc);
    const decl = declAt(lines, range.start.line);
    if (!decl || !sync.isStale(lines, decl)) return [];
    const a = new vscode.CodeAction(t('Update comment to match the declaration (Doxquill)'), vscode.CodeActionKind.QuickFix);
    a.command = { command: 'doxquill.syncComment', title: a.title, arguments: [decl.startLine] };
    a.isPreferred = true;
    return [a];
  },
};

// ---------- Pro ----------
async function requirePro(license) {
  if (await license.isPro()) return true;
  const buy = t('Get Pro ({0}, one-time)', PRICE_LABEL);
  const enter = t('Enter license key');
  const pick = await vscode.window.showInformationMessage(
    t('This is a Doxquill Pro feature: AI descriptions with your own key or a local model, update a whole file, and a workspace report.'),
    ...(isConfigured() && !BUY_URL.startsWith('REPLACE') ? [buy] : []),
    enter,
  );
  if (pick === buy) vscode.env.openExternal(vscode.Uri.parse(BUY_URL));
  if (pick === enter) await vscode.commands.executeCommand('doxquill.enterLicense');
  return license.isPro();
}

async function syncFile(license) {
  const ed = cEditor();
  if (!ed || !(await requirePro(license))) return;
  const o = opts();
  const lines = linesOf(ed.document);
  const results = allDecls(lines).filter((d) => sync.isStale(lines, d))
    .map((d) => sync.syncComment(lines, d, { ...o, removeStale: o.removeStale === 'always' }))
    .filter((r) => r && r.changed);
  if (!results.length) { vscode.window.showInformationMessage(t('Every documented parameter in this file matches its declaration.')); return; }
  await ed.edit((e) => { for (const r of results) replaceBlock(e, ed.document, r); });
  const kept = o.removeStale === 'always' ? 0 : results.reduce((n, r) => n + r.removed.length, 0);
  vscode.window.showInformationMessage(t('Doxquill: {0} comments updated.', results.length) + (kept ? ' ' + t('{0} entries for removed parameters were kept. Check them.', kept) : ''));
}

async function aiFill(context, license) {
  const ed = cEditor();
  if (!ed || !(await requirePro(license))) return;
  const lines = linesOf(ed.document);
  const decl = declAt(lines, ed.selection.active.line);
  if (!decl) { vscode.window.showInformationMessage(t('Put the cursor on a function, class or macro (or the line right above it).')); return; }
  const o = opts();
  const ind = indentOf(lines[decl.startLine]);
  const skeleton = format.build(decl, o).join('\n');
  const source = lines.slice(decl.startLine, Math.min(lines.length, decl.endLine + 60)).join('\n');
  try {
    const comment = await vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: t('Doxquill: writing comment for {0}…', decl.name) }, async () => {
      if (o.provider === 'ollama') return ai.viaOllama({ url: o.ollamaUrl, model: o.ollamaModel, source, skeleton });
      let apiKey = await context.secrets.get(SECRET);
      if (!apiKey) { await vscode.commands.executeCommand('doxquill.setApiKey'); apiKey = await context.secrets.get(SECRET); if (!apiKey) return null; }
      return ai.viaAnthropic({ apiKey, model: o.model, source, skeleton });
    });
    if (!comment) { vscode.window.showWarningMessage(t('The AI did not return a comment. Try again.')); return; }
    const text = comment.replace(/\r/g, '').split('\n').map((l) => ind + l.trim().replace(/^\*/, ' *')).join('\n');
    const existing = sync.readBlock(lines, decl.startLine);
    await ed.edit((e) => {
      if (existing) e.replace(new vscode.Range(existing.start, 0, existing.end, lines[existing.end].length), text);
      else e.insert(new vscode.Position(templateStart(lines, decl.startLine), 0), text + '\n');
    });
  } catch (err) {
    const status = err?.status;
    const msg = status === 401 ? t('Your Anthropic API key was rejected. Run "Doxquill: Set Anthropic API Key" again.')
      : status === 429 ? t('Rate limited by the AI provider. Try again in a moment.')
        : err?.code === 'ollama' || /ECONNREFUSED/.test(String(err?.cause || err)) ? t('Could not reach Ollama. Is it running?')
          : t('AI request failed: {0}', String(err?.message || err));
    vscode.window.showErrorMessage(msg);
  }
}

async function report(license) {
  const files = await vscode.workspace.findFiles('**/*.{c,h,cc,cpp,cxx,hpp,hh,hxx,cu,cuh,ino}', '{**/node_modules/**,**/build/**,**/out/**,**/.git/**,**/third_party/**,**/vendor/**}', 5000);
  const missing = [], stale = [];
  for (const uri of files) {
    const lines = Buffer.from(await vscode.workspace.fs.readFile(uri)).toString('utf8').split(/\r?\n/);
    for (const d of allDecls(lines)) {
      if (d.kind !== 'function') continue;
      if (!sync.readBlock(lines, d.startLine)) missing.push({ uri, line: d.startLine, name: d.name });
      else if (sync.isStale(lines, d)) stale.push({ uri, line: d.startLine, name: d.name });
    }
  }
  const pro = await license.isPro();
  const out = vscode.window.createOutputChannel('Doxquill');
  const where = (r) => `${vscode.workspace.asRelativePath(r.uri)}:${r.line + 1}  ${r.name}`;
  out.clear();
  out.appendLine(t('{0} functions without a Doxygen comment in {1} files.', missing.length, files.length));
  out.appendLine(t('{0} comments whose parameters no longer match the code.', stale.length));
  if (pro) {
    if (missing.length) { out.appendLine(''); out.appendLine(t('Missing:')); missing.forEach((r) => out.appendLine(where(r))); }
    if (stale.length) { out.appendLine(''); out.appendLine(t('Out of date:')); stale.forEach((r) => out.appendLine(where(r))); }
  } else if (missing.length || stale.length) {
    out.appendLine(t('Doxquill Pro lists every location and can update a whole file at once.'));
  }
  out.show(true);
  return { missing: missing.length, stale: stale.length };
}

// ---------- activation ----------
function activate(context) {
  const license = makeLicense(context.globalState, { label: `VS Code (${process.platform})` });
  const reg = (id, fn) => context.subscriptions.push(vscode.commands.registerCommand(id, fn));
  reg('doxquill.generate', generate);
  reg('doxquill.syncComment', (line) => syncOne(line));
  reg('doxquill.syncFile', () => syncFile(license));
  reg('doxquill.generateAI', () => aiFill(context, license));
  reg('doxquill.report', () => report(license));
  reg('doxquill.setApiKey', async () => {
    const key = await vscode.window.showInputBox({ prompt: t('Anthropic API key (stored in VS Code secret storage on this machine)'), password: true, ignoreFocusOut: true });
    if (key) { await context.secrets.store(SECRET, key.trim()); vscode.window.showInformationMessage(t('API key saved.')); }
  });
  reg('doxquill.clearApiKey', async () => { await context.secrets.delete(SECRET); vscode.window.showInformationMessage(t('API key removed.')); });
  reg('doxquill.enterLicense', async () => {
    const key = await vscode.window.showInputBox({ prompt: t('Doxquill Pro license key'), ignoreFocusOut: true });
    if (!key) return;
    try {
      await license.activate(key);
      vscode.window.showInformationMessage(t('Doxquill Pro is active. Thank you!'));
    } catch (err) {
      const msg = { invalid: t('That key was not found. Check for typos.'), network: t('Could not reach the license server. Try again.'), limit: t('This key is already active on too many machines. Remove it from one first.'), revoked: t('This key is no longer valid.'), wrong_product: t('This key is for a different product.') }[err.code] || t('Something went wrong. Try again later.');
      vscode.window.showErrorMessage(msg);
    }
  });
  reg('doxquill.removeLicense', async () => { await license.deactivate(); vscode.window.showInformationMessage(t('License key removed from this machine.')); });
  reg('doxquill.buyPro', () => {
    if (BUY_URL.startsWith('REPLACE')) { vscode.window.showInformationMessage(t('Doxquill Pro is not on sale yet.')); return; }
    vscode.env.openExternal(vscode.Uri.parse(BUY_URL));
  });
  context.subscriptions.push(
    vscode.workspace.onDidChangeTextDocument(onEnter),
    vscode.languages.registerCodeActionsProvider(SELECTOR, codeActions, { providedCodeActionKinds: [vscode.CodeActionKind.QuickFix] }),
  );
  return { _test: { license, state: context.globalState, report } };
}

function deactivate() {}

module.exports = { activate, deactivate };

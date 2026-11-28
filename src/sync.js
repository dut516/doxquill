// Keep an existing Doxygen comment in step with its declaration: add new @param/@tparam entries,
// carry descriptions over to renamed parameters, follow the new order. Text the user wrote is never
// changed; entries for removed parameters are kept unless removeStale is set.
'use strict';

const { DEFAULTS } = require('./format');

const NAME = '[A-Za-z_][A-Za-z0-9_]*|\\.\\.\\.';
// " * @param[in] name text"  /  "/// \param name text"  /  "* @tparam T text"
const RE_ENTRY = new RegExp(`^(\\s*(?:\\/\\*\\*|\\/\\*!|\\/\\/\\/|\\/\\/!|\\*)?\\s*)([@\\\\])(t?param)(\\[[^\\]]*\\])?\\s+(${NAME})(?![A-Za-z0-9_])(.*)$`);
const RE_TAG = /^\s*(?:\/\*\*|\/\*!|\/\/\/|\/\/!|\*)?\s*[@\\][A-Za-z]+/;

// The comment block that ends right above the declaration (no blank line between), or null.
function readBlock(lines, declStart) {
  let end = declStart - 1;
  while (end >= 0 && /^\s*template\s*</.test(lines[end])) end--; // template<> on its own line belongs to the decl
  if (end < 0) return null;
  const last = lines[end];
  if (/\*\/\s*$/.test(last)) {
    let start = end;
    while (start >= 0 && !/\/\*/.test(lines[start])) start--;
    if (start < 0 || !/\/\*[*!]/.test(lines[start])) return null;
    return { start, end, kind: 'block' };
  }
  if (/^\s*\/\/[\/!]/.test(last)) {
    let start = end;
    while (start - 1 >= 0 && /^\s*\/\/[\/!]/.test(lines[start - 1])) start--;
    return { start, end, kind: 'line' };
  }
  return null;
}

// Parse entries inside the block: [{ tag:'param'|'tparam', name, from, to }] (line indexes, inclusive).
function entries(lines, block) {
  const out = [];
  for (let i = block.start; i <= block.end; i++) {
    const m = RE_ENTRY.exec(lines[i]);
    if (m) { out.push({ tag: m[3], name: m[5], from: i, to: i, sigil: m[2], lead: m[1] }); continue; }
    const prev = out[out.length - 1];
    if (prev && prev.to === i - 1 && !RE_TAG.test(lines[i]) && !/\*\/\s*$/.test(lines[i]) && stripMarker(lines[i]).trim()) prev.to = i;
  }
  return out;
}

const stripMarker = (l) => l.replace(/^\s*(?:\/\*\*|\/\*!|\/\/\/|\/\/!|\*\/|\*)?/, '');

// Position-based pairing of old and new names (same idea as Docquill's Python sync).
function matchNames(oldNames, newNames) {
  let removed = oldNames.filter((n) => !newNames.includes(n));
  let added = newNames.filter((n) => !oldNames.includes(n));
  const renamed = [];
  for (const r of removed.slice()) {
    const cand = newNames[oldNames.indexOf(r)];
    if (cand && added.includes(cand)) { renamed.push([r, cand]); removed = removed.filter((x) => x !== r); added = added.filter((x) => x !== cand); }
  }
  return { removed, added, renamed };
}

function renameIn(line, from, to) {
  return line.replace(new RegExp(`([@\\\\]t?param(?:\\[[^\\]]*\\])?\\s+)${from.replace(/\./g, '\\.')}(?![A-Za-z0-9_])`), `$1${to}`);
}

// Returns null when there is no comment; otherwise { changed, start, end, lines, added, renamed, removed }.
function syncComment(lines, decl, opts = {}) {
  const o = { ...DEFAULTS, ...opts };
  const block = readBlock(lines, decl.startLine);
  if (!block) return null;
  const found = entries(lines, block);
  const result = { start: block.start, end: block.end, added: [], renamed: [], removed: [], hadEntries: found.length > 0 };
  const groups = { tparam: decl.tparams, param: decl.params.filter((p) => p.name).map((p) => p.name) };
  const blockLines = lines.slice(block.start, block.end + 1);
  const rel = (i) => i - block.start;
  // Build a new list of entry chunks per tag in the declaration's order.
  const plan = {};
  for (const tag of ['tparam', 'param']) {
    const have = found.filter((e) => e.tag === tag);
    const want = groups[tag];
    const { removed, added, renamed } = matchNames(have.map((e) => e.name), want);
    result.added.push(...added);
    result.renamed.push(...renamed);
    result.removed.push(...removed);
    const byName = new Map(have.map((e) => [e.name, e]));
    const renameFrom = new Map(renamed.map(([a, b]) => [b, a]));
    const chunks = [];
    for (const name of want) {
      const src = byName.get(name) || byName.get(renameFrom.get(name));
      if (src) {
        const chunk = blockLines.slice(rel(src.from), rel(src.to) + 1);
        if (renameFrom.has(name)) chunk[0] = renameIn(chunk[0], renameFrom.get(name), name);
        chunks.push(chunk);
      } else {
        const tpl = (tag === 'param' ? o.paramTemplate : o.tparamTemplate).replace(/\{param\}/g, name).replace(/\s+$/, '');
        const model = have[0] || found[0];
        const indent = (/^(\s*)/.exec(lines[block.start]) || ['', ''])[1];
        const lead = model ? model.lead : indent + (block.kind === 'line' ? '/// ' : o.commentPrefix);
        chunks.push([lead + (model && model.sigil === '\\' ? tpl.replace(/^@/, '\\') : tpl)]);
      }
    }
    if (!opts.removeStale) for (const name of removed) { const e = byName.get(name); chunks.push(blockLines.slice(rel(e.from), rel(e.to) + 1)); }
    plan[tag] = { have, chunks };
  }

  // Rewrite: every existing @tparam/@param line is dropped and the new chunks (tparams first, then
  // params) go where the first entry used to be. With no entries yet, they go before the closing
  // line, after a blank comment line if the comment already has text.
  const out = [];
  const skip = new Set();
  for (const e of found) for (let i = e.from; i <= e.to; i++) skip.add(i);
  const firstEntry = found.length ? Math.min(...found.map((e) => e.from)) : -1;
  const newEntries = [...plan.tparam.chunks.flat(), ...plan.param.chunks.flat()];
  // Closing "*/" on its own line; for "text */" on the last line we insert before that line too.
  const closing = block.kind === 'block' ? block.end : -1;
  const blank = () => {
    const lead = (/^(\s*)/.exec(lines[block.start]) || ['', ''])[1];
    return block.kind === 'line' ? lead + '///' : lead + o.commentPrefix.replace(/\s+$/, '');
  };
  const singleLine = block.kind === 'block' && block.start === block.end; // "/** Brief. */"
  if (singleLine && firstEntry < 0 && newEntries.length) {
    // Grow "/** Brief. */" into a multi-line comment.
    const m = /^(\s*)(\/\*[*!])\s*(.*?)\s*\*\/\s*$/.exec(lines[block.start]);
    const lead = m[1];
    out.push(lead + m[2], lead + o.commentPrefix + m[3], blank(), ...newEntries, lead + (o.lastLine || ' */'));
  } else {
    for (let i = block.start; i <= block.end; i++) {
      if (i === firstEntry) out.push(...newEntries);
      if (firstEntry < 0 && i === closing && newEntries.length) {
        if (stripMarker(out[out.length - 1] || '').trim()) out.push(blank());
        out.push(...newEntries);
      }
      if (!skip.has(i)) out.push(lines[i]);
    }
    if (firstEntry < 0 && block.kind === 'line' && newEntries.length) out.push(blank(), ...newEntries);
  }
  result.lines = out;
  result.changed = out.length !== blockLines.length || out.some((l, k) => l !== blockLines[k]);
  return result;
}

// Is there a comment whose documented parameters no longer match the declaration?
function isStale(lines, decl) {
  const block = readBlock(lines, decl.startLine);
  if (!block) return false;
  const found = entries(lines, block);
  if (!found.some((e) => e.tag === 'param') && !decl.params.length) return false;
  if (!found.length) return false;
  const names = (tag) => found.filter((e) => e.tag === tag).map((e) => e.name).join(',');
  return names('param') !== decl.params.filter((p) => p.name).map((p) => p.name).join(',') ||
    (found.some((e) => e.tag === 'tparam') && names('tparam') !== decl.tparams.join(','));
}

module.exports = { syncComment, isStale, readBlock, entries, matchNames };

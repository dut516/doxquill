// Builds Doxygen comments. Output matches doxdocgen's defaults (and honors its settings), so people
// switching from "Doxygen Documentation Generator" get the same comments they are used to.
'use strict';

const DEFAULTS = {
  firstLine: '/**',
  commentPrefix: ' * ',
  lastLine: ' */',
  briefTemplate: '@brief {text}',
  paramTemplate: '@param {param} ',
  tparamTemplate: '@tparam {param} ',
  returnTemplate: '@return {type} ',
  includeTypeAtReturn: true,
  boolReturnsTrueFalse: true,
  generateSmartText: true,
  splitCasingSmartText: true,
  ctorText: 'Construct a new {name} object',
  dtorText: 'Destroy the {name} object',
  getterText: 'Get the {name} object',
  setterText: 'Set the {name} object',
  factoryMethodText: 'Create a {name} object',
  order: ['brief', 'empty', 'tparam', 'param', 'return', 'custom'],
  customTags: [],
  // file header
  fileOrder: ['file', 'author', 'brief', 'version', 'date', 'empty', 'copyright', 'empty', 'custom'],
  fileTemplate: '@file {name}',
  authorTag: '@author {author} ({email})',
  authorName: 'your name',
  authorEmail: 'you@domain.com',
  versionTag: '@version 0.1',
  dateTemplate: '@date {date}',
  dateFormat: 'YYYY-MM-DD',
  copyrightTag: ['@copyright Copyright (c) {year}'],
  fileCustomTag: [],
};

const esc = (s) => String(s).replace(/[$}\\]/g, (c) => '\\' + c);

function splitCasing(s) {
  return s.replace(/_/g, ' ').replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/\s+/g, ' ').trim();
}

// doxdocgen-style "smart text" for the brief line.
function smartText(decl, o) {
  if (!o.generateSmartText || decl.kind !== 'function') return '';
  const fill = (tpl, name) => tpl.replace(/\{name\}/g, o.splitCasingSmartText ? splitCasing(name) : name);
  const owner = (decl.qualifiedName || '').includes('::') ? decl.qualifiedName.split('::').slice(-2, -1)[0].replace(/<.*$/, '').trim() : decl.name.replace(/^~/, '');
  if (decl.isCtor) return fill(o.ctorText, owner || decl.name);
  if (decl.isDtor) return fill(o.dtorText, decl.name.replace(/^~/, ''));
  let m = /^(?:get|Get|GET_?)([A-Z_].*)$/.exec(decl.name) || /^get_(.+)$/.exec(decl.name);
  if (m) return fill(o.getterText, m[1].replace(/^_/, ''));
  m = /^(?:set|Set|SET_?)([A-Z_].*)$/.exec(decl.name) || /^set_(.+)$/.exec(decl.name);
  if (m) return fill(o.setterText, m[1].replace(/^_/, ''));
  m = /^(?:create|Create|make|Make)([A-Z_].*)$/.exec(decl.name) || /^(?:create|make)_(.+)$/.exec(decl.name);
  if (m) return fill(o.factoryMethodText, m[1].replace(/^_/, ''));
  return '';
}

function formatDate(fmt, d) {
  const p = (n) => String(n).padStart(2, '0');
  return fmt.replace(/YYYY/g, d.getFullYear()).replace(/MM/g, p(d.getMonth() + 1)).replace(/DD/g, p(d.getDate()));
}

// Content lines (without comment markers) for a declaration. Each "slot" the user should fill is
// returned with { text, slot: true } so the caller can turn it into a snippet tab stop.
function contentLines(decl, opts = {}) {
  const o = { ...DEFAULTS, ...opts };
  const sections = {
    brief: () => {
      const value = smartText(decl, o);
      const [pre, post = ''] = o.briefTemplate.split('{text}');
      return [{ text: pre + value + post, pre, value, post, slot: true }];
    },
    empty: () => [{ text: '', empty: true }],
    tparam: () => decl.tparams.map((n) => ({ text: o.tparamTemplate.replace(/\{param\}/g, n), slot: true, param: n, tag: 'tparam' })),
    param: () => decl.params.filter((p) => p.name).map((p) => ({ text: o.paramTemplate.replace(/\{param\}/g, p.name), slot: true, param: p.name, tag: 'param' })),
    return: () => {
      const r = decl.returnType;
      if (decl.kind !== 'function' || !r || /^(static\s+)?void$/.test(r.trim())) return [];
      const tpl = o.includeTypeAtReturn ? o.returnTemplate : o.returnTemplate.replace(/\{type\}\s*/g, '');
      if (o.boolReturnsTrueFalse && /^(const\s+)?bool$/.test(r.trim())) {
        return [{ text: tpl.replace(/\{type\}/g, 'true'), slot: true }, { text: tpl.replace(/\{type\}/g, 'false'), slot: true }];
      }
      return [{ text: tpl.replace(/\{type\}/g, r), slot: true }];
    },
    custom: () => (o.customTags || []).map((t) => ({ text: t, slot: false })),
  };
  const out = [];
  for (const key of o.order) {
    const part = sections[key] ? sections[key]() : [];
    if (key === 'empty') { if (out.length && !out[out.length - 1].empty) out.push(...part); continue; }
    out.push(...part);
  }
  while (out.length && out[out.length - 1].empty) out.pop();
  return out;
}

function fileContentLines(fileName, opts = {}, now = new Date()) {
  const o = { ...DEFAULTS, ...opts };
  const out = [];
  const map = {
    file: () => [{ text: o.fileTemplate.replace(/\{name\}/g, fileName), slot: false }],
    author: () => [{ text: o.authorTag.replace(/\{author\}/g, o.authorName).replace(/\{email\}/g, o.authorEmail), slot: false }],
    brief: () => [{ text: o.briefTemplate.replace(/\{text\}/g, ''), slot: true }],
    version: () => [{ text: o.versionTag, slot: false }],
    date: () => [{ text: o.dateTemplate.replace(/\{date\}/g, formatDate(o.dateFormat, now)), slot: false }],
    copyright: () => o.copyrightTag.map((t) => ({ text: t.replace(/\{year\}/g, now.getFullYear()), slot: false })),
    custom: () => (o.fileCustomTag || []).map((t) => ({ text: t.replace(/\{year\}/g, now.getFullYear()), slot: false })),
    empty: () => [{ text: '', empty: true }],
  };
  for (const key of o.fileOrder) {
    const part = map[key] ? map[key]() : [];
    if (key === 'empty') { if (out.length && !out[out.length - 1].empty) out.push(...part); continue; }
    out.push(...part);
  }
  while (out.length && out[out.length - 1].empty) out.pop();
  return out;
}

// Wrap content lines in comment markers. snippet=true turns slots into tab stops ${n}.
function render(content, opts = {}, { snippet = false, indent = '' } = {}) {
  const o = { ...DEFAULTS, ...opts };
  let n = 0;
  const t = (x) => (snippet ? esc(x) : x);
  const lines = [];
  if (o.firstLine) lines.push(indent + t(o.firstLine));
  for (const c of content) {
    let body = t(c.text);
    if (snippet && c.slot) {
      // brief: "@brief ${1:smart text}"; other slots: "@param a ${2}"
      body = c.pre !== undefined
        ? esc(c.pre) + `\${${++n}${c.value ? ':' + esc(c.value) : ''}}` + esc(c.post)
        : esc(c.text) + `\${${++n}}`;
    }
    const line = indent + t(o.commentPrefix) + body;
    lines.push(c.empty || !snippet ? line.replace(/\s+$/, '') : line);
  }
  if (o.lastLine) lines.push(indent + t(o.lastLine));
  return lines;
}

function build(decl, opts = {}, renderOpts = {}) {
  return render(contentLines(decl, opts), opts, renderOpts);
}

module.exports = { DEFAULTS, build, render, contentLines, fileContentLines, smartText, splitCasing, formatDate };

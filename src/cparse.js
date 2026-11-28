// C / C++ / CUDA declaration parser for Doxygen comments. Pure functions over an array of lines
// (no VS Code API) so it runs in plain Node tests.
//
// parseDeclaration(lines, startLine) reads the declaration that starts at or below startLine and returns
//   { kind: 'function'|'macro'|'type'|'variable'|'unknown', name, returnType, params:[{name,type}],
//     tparams:[name], isCtor, isDtor, startLine, endLine }
'use strict';

const SPECIFIERS = new Set([
  'static', 'inline', 'virtual', 'explicit', 'constexpr', 'consteval', 'constinit', 'extern', 'friend',
  'typename', 'register', 'thread_local', 'mutable', '__inline', '__forceinline', '__host__', '__device__',
  '__global__', 'CUDA_CALLABLE', 'noexcept',
]);
// Export macros and calling conventions that are not part of the return type:
// MYLIB_API, SPVC_PUBLIC_API, FOO_EXPORT, DLLEXPORT, WINAPI, APIENTRY, __stdcall, ...
const DECORATION = /^(?:[A-Z][A-Z0-9_]*_(?:API|EXPORTS?|IMPORT|DLL|DECL|PUBLIC|CALL|EXTERN|INLINE)|(?:DLL)?EXPORT|WINAPI|APIENTRY|CALLBACK|WINAPIV|NTAPI|__stdcall|__cdecl|__fastcall|__vectorcall|__thiscall|_stdcall|_cdecl)$/;

const TYPE_KEYWORDS = new Set([
  'const', 'volatile', 'unsigned', 'signed', 'short', 'long', 'int', 'char', 'float', 'double', 'void',
  'bool', 'auto', 'struct', 'class', 'enum', 'union', 'restrict', '__restrict', 'wchar_t', 'char8_t',
  'char16_t', 'char32_t', 'size_t', '_Bool',
]);

// Blank out comments and string/char literals (same length, so columns stay valid).
function maskCode(text) {
  let out = '';
  let i = 0;
  while (i < text.length) {
    const c = text[i];
    const n = text[i + 1];
    if (c === '/' && n === '/') { const e = text.indexOf('\n', i); const end = e < 0 ? text.length : e; out += ' '.repeat(end - i); i = end; continue; }
    if (c === '/' && n === '*') { const e = text.indexOf('*/', i + 2); const end = e < 0 ? text.length : e + 2; out += text.slice(i, end).replace(/[^\n]/g, ' '); i = end; continue; }
    if (c === '"' || c === "'") {
      let j = i + 1;
      while (j < text.length && text[j] !== c && text[j] !== '\n') { if (text[j] === '\\') j++; j++; }
      out += c + ' '.repeat(Math.max(0, j - i - 1)) + (j < text.length ? c : '');
      i = j + 1;
      continue;
    }
    out += c;
    i++;
  }
  return out;
}

// Split on a separator at nesting depth 0 for (), [], {}, and <> (template brackets).
function splitTopLevel(text, sep = ',') {
  const out = [];
  let depth = 0, angle = 0, cur = '';
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if ('([{'.includes(c)) depth++;
    else if (')]}'.includes(c)) depth--;
    else if (c === '<' && depth === 0 && text[i + 1] !== '<' && text[i - 1] !== '<') angle++;
    else if (c === '>' && depth === 0 && angle > 0 && text[i - 1] !== '-') angle--;
    if (c === sep && depth === 0 && angle === 0) { out.push(cur); cur = ''; continue; }
    cur += c;
  }
  if (cur.trim()) out.push(cur);
  return out.map((s) => s.trim()).filter(Boolean);
}

const IDENT = /[A-Za-z_]\w*/g;

// "const std::map<int, T>& items = {}" -> { name: 'items', type: 'const std::map<int, T>&' }
function parseParam(raw) {
  let text = raw.replace(/\[\[[^\]]*\]\]/g, ' ').trim();
  if (!text || text === 'void') return null;
  if (text === '...') return { name: '...', type: '...' };
  const eq = splitTopLevel(text, '=');
  if (eq.length > 1) text = eq[0].trim();
  // function pointer / reference: void (*cb)(int)  or  int (&arr)[3]
  const fp = /\(\s*[*&^]+\s*([A-Za-z_]\w*)\s*\)/.exec(text);
  if (fp) return { name: fp[1], type: text.replace(fp[1], '').replace(/\s+/g, ' ').trim() };
  // strip array suffixes: int a[10][2]
  const arr = /(\s*\[[^\]]*\])+\s*$/.exec(text);
  const suffix = arr ? arr[0].trim() : '';
  if (arr) text = text.slice(0, arr.index).trim();
  const variadicPack = /\.\.\.\s*([A-Za-z_]\w*)$/.exec(text);
  const m = /([A-Za-z_]\w*)\s*$/.exec(text);
  if (!m) return { name: '', type: (text + suffix).trim() };
  const before = text.slice(0, m.index).trim();
  // A lone type like "int" or "const char*" with no name: unnamed parameter.
  if (!before || /::\s*$/.test(before) || (TYPE_KEYWORDS.has(m[1]) && !/[*&]\s*$/.test(before))) {
    return { name: '', type: (text + suffix).trim() };
  }
  return { name: variadicPack ? variadicPack[1] : m[1], type: (before + (suffix ? ' ' + suffix : '')).replace(/\s+/g, ' ').trim() };
}

// Template parameter names from "typename T, class U = int, int N, typename... Args"
function parseTemplateParams(inner) {
  return splitTopLevel(inner).map((p) => {
    const noDefault = splitTopLevel(p, '=')[0].trim();
    const m = /([A-Za-z_]\w*)\s*$/.exec(noDefault.replace(/\.\.\./g, ' '));
    return m && !['typename', 'class'].includes(m[1]) ? m[1] : null;
  }).filter(Boolean);
}

// Collect the declaration text starting at startLine (skipping blank lines and comment lines).
function collect(lines, startLine, maxLines = 40) {
  let i = startLine;
  while (i < lines.length && (!lines[i].trim() || /^\s*(\/\/|\/\*|\*)/.test(lines[i]))) {
    if (/^\s*\/\*/.test(lines[i]) && !/\*\//.test(lines[i])) {
      while (i < lines.length && !/\*\//.test(lines[i])) i++;
    }
    i++;
  }
  if (i >= lines.length) return null;
  const first = i;
  if (/^\s*#\s*define\b/.test(lines[i])) {
    let text = lines[i], end = i;
    while (/\\\s*$/.test(lines[end]) && end + 1 < lines.length) { end++; text += '\n' + lines[end]; }
    return { text, first, end, macro: true };
  }
  let text = '', depth = 0, end = i;
  for (let j = i; j < lines.length && j < i + maxLines; j++) {
    const masked = maskCode(lines[j]);
    let cut = -1;
    for (let k = 0; k < masked.length; k++) {
      const c = masked[k];
      if (c === '(' || c === '[') depth++;
      else if (c === ')' || c === ']') depth--;
      else if (depth <= 0 && (c === '{' || c === ';')) { cut = k; break; }
      else if (depth <= 0 && c === ':' && masked[k + 1] !== ':' && masked[k - 1] !== ':' && /\)\s*(const\s*)?(noexcept\s*)?$/.test(text + masked.slice(0, k))) { cut = k; break; } // ctor initializer list
    }
    text += (j > i ? '\n' : '') + (cut >= 0 ? masked.slice(0, cut) : masked);
    end = j;
    if (cut >= 0) return { text, first, end, terminator: masked[cut] };
  }
  return { text, first, end, terminator: null };
}

function parseDeclaration(lines, startLine) {
  const got = collect(lines, startLine);
  if (!got) return null;
  const base = { startLine: got.first, endLine: got.end, params: [], tparams: [], returnType: null, isCtor: false, isDtor: false };

  if (got.macro) {
    const m = /#\s*define\s+([A-Za-z_]\w*)(\(([^)]*)\))?/.exec(got.text);
    if (!m) return { ...base, kind: 'unknown', name: '' };
    const params = m[2] ? splitTopLevel(m[3]).map((p) => ({ name: p.trim(), type: '' })).filter((p) => p.name) : [];
    return { ...base, kind: 'macro', name: m[1], params };
  }

  let text = got.text.replace(/\s+/g, ' ').trim();
  text = text.replace(/\[\[[^\]]*\]\]/g, ' ').replace(/__attribute__\s*\(\([^)]*\)\)/g, ' ').replace(/__declspec\s*\([^)]*\)/g, ' ').trim();

  // template<...> prefix (possibly several, e.g. member templates of class templates)
  let tparams = [];
  for (;;) {
    const t = /^template\s*</.exec(text);
    if (!t) break;
    let depth = 1, k = t[0].length;
    for (; k < text.length && depth > 0; k++) { if (text[k] === '<') depth++; else if (text[k] === '>') depth--; }
    tparams = parseTemplateParams(text.slice(t[0].length, k - 1));
    text = text.slice(k).trim();
  }
  base.tparams = tparams;

  // class / struct / union / enum definitions
  const ty = /^(?:typedef\s+)?(class|struct|union|enum(?:\s+class|\s+struct)?)\s+(?:[A-Z_][A-Z0-9_]*\s+)?([A-Za-z_]\w*)?/.exec(text);
  if (ty && !/\(/.test(text.split(/[:{]/)[0].slice(ty[0].length))) {
    return { ...base, kind: 'type', name: ty[2] || '', typeKind: ty[1] };
  }

  // function: the last top-level (...) group before trailing qualifiers
  const open = findParamOpen(text);
  if (open < 0) {
    const v = /([A-Za-z_]\w*)\s*(\[[^\]]*\])?\s*(=.*)?$/.exec(text);
    return { ...base, kind: v ? 'variable' : 'unknown', name: v ? v[1] : '' };
  }
  let depth = 0, close = open;
  for (; close < text.length; close++) { if (text[close] === '(') depth++; else if (text[close] === ')') { depth--; if (depth === 0) break; } }
  const head = text.slice(0, open).trim();
  const inner = text.slice(open + 1, close);
  const tail = text.slice(close + 1).trim();

  const nm = /((?:[A-Za-z_]\w*\s*(?:<[^()]*>)?\s*::\s*)*(?:operator\s*(?:\(\)|[^\s(A-Za-z_]+|[A-Za-z_][\w\s:*&<>]*?)|~?\s*[A-Za-z_]\w*))\s*$/.exec(head);
  if (!nm) return { ...base, kind: 'unknown', name: '' };
  const qualified = nm[1].replace(/\s+/g, ' ').trim();
  const shortName = qualified.split('::').pop().trim();
  let ret = head.slice(0, nm.index).trim();
  ret = ret.split(/\s+/).filter((w) => !SPECIFIERS.has(w) && !DECORATION.test(w)).join(' ').replace(/\s*([*&])\s*/g, '$1 ').replace(/\s+/g, ' ').trim();
  ret = ret.replace(/ ([*&])/g, '$1');
  const trailing = /->\s*(.+?)\s*(?:override|final|=\s*\w+|requires\b.*)?$/.exec(tail);
  if ((ret === 'auto' || ret === 'decltype(auto)') && trailing) ret = trailing[1].trim();

  // No return type and not an operator: a constructor (in-class "Foo(int)" or out-of-class "Foo::Foo(int)").
  const isDtor = shortName.startsWith('~');
  const isCtor = !isDtor && !ret && !/^operator\b/.test(shortName);
  const params = splitTopLevel(inner).map(parseParam).filter(Boolean);
  return {
    ...base,
    kind: 'function',
    name: shortName.replace(/^~\s*/, '~'),
    qualifiedName: qualified,
    returnType: isCtor || isDtor ? null : ret || null,
    params,
    isCtor,
    isDtor,
  };
}

// Index of the '(' that opens the parameter list: the first top-level '(' whose group is followed
// only by qualifiers (const, noexcept(...), override, -> T, = 0, ...) or by another () for
// function-returning-function-pointer edge cases we do not try to support.
function findParamOpen(text) {
  let depth = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '(') {
      if (depth === 0) {
        const before = text.slice(0, i);
        // skip "decltype(", "alignas(", "__attribute__((" and function-pointer return "(*name)("
        if (/\b(decltype|alignas|noexcept|requires)\s*$/.test(before)) { depth++; continue; }
        if (/operator\s*$/.test(before) && text[i + 1] === ')') { i++; continue; } // operator()
        if (/[A-Za-z_]\w*\s*$|operator\s*[^\sA-Za-z_]+\s*$|>\s*$/.test(before)) return i;
      }
      depth++;
    } else if (c === ')') depth--;
  }
  return -1;
}

module.exports = { parseDeclaration, parseParam, parseTemplateParams, splitTopLevel, maskCode, collect };

'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { parseDeclaration } = require('../src/cparse');
const { syncComment, isStale } = require('../src/sync');

const L = (s) => s.replace(/^\n/, '').split('\n');
function run(src, opts = {}) {
  const lines = L(src);
  const declLine = lines.findIndex((l, i) => i > 0 && !/^\s*(\/\*|\*|\/\/)/.test(l) && l.trim());
  const decl = parseDeclaration(lines, declLine);
  const r = syncComment(lines, decl, opts);
  const out = r ? [...lines.slice(0, r.start), ...r.lines, ...lines.slice(r.end + 1)].join('\n') : null;
  return { r, out, lines, decl };
}

test('added parameter: appended in order, descriptions untouched', () => {
  const { r, out } = run(`
/**
 * @brief Load a file.
 *
 * @param path Where it lives.
 *             Can be relative.
 * @return int Bytes read.
 */
int load(const char* path, int flags);`);
  assert.deepEqual(r.added, ['flags']);
  assert.ok(out.includes(' * @param path Where it lives.\n *             Can be relative.\n * @param flags\n * @return int Bytes read.'), out);
});

test('rename + reorder at once: nothing is lost; old entry kept for the user to merge', () => {
  const { r, out } = run(`
/**
 * @brief Copy.
 * @param dst Destination buffer.
 * @param src Source buffer.
 */
void copy(char* src, char* target);`);
  assert.deepEqual([r.added, r.removed, r.renamed], [['target'], ['dst'], []]);
  assert.ok(out.includes(' * @param src Source buffer.\n * @param target\n * @param dst Destination buffer.'), out);
});

test('reorder only: descriptions follow their names', () => {
  const { out } = run(`
/**
 * @param a Alpha.
 * @param b Beta.
 */
void f(int b, int a);`);
  assert.ok(out.includes(' * @param b Beta.\n * @param a Alpha.'), out);
});

test('pure rename by position', () => {
  const { r, out } = run(`
/**
 * @param a The input.
 * @param b Second.
 */
void f(int input, int b);`);
  assert.deepEqual(r.renamed, [['a', 'input']]);
  assert.ok(out.includes(' * @param input The input.\n * @param b Second.'), out);
});

test('removed parameter kept unless removeStale', () => {
  const src = `
/**
 * @param a A.
 * @param gone Was removed.
 */
void f(int a);`;
  assert.ok(run(src).out.includes('@param gone Was removed.'));
  assert.ok(!run(src, { removeStale: true }).out.includes('gone'));
});

test('template params and backslash style', () => {
  const { out } = run(`
/*!
 * \\brief Clamp.
 * \\param v Value.
 */
template <typename T>
T clamp(T v, T lo, T hi);`);
  assert.ok(out.includes(' * \\tparam T\n * \\param v Value.\n * \\param lo\n * \\param hi'), out);
});

test('/// line comments, [in]/[out] directions survive', () => {
  const { out } = run(`
/// Reads a block.
/// @param[in] fd File descriptor.
/// @param[out] buf Target.
ssize_t read_block(int fd, void* buf, size_t len);`);
  assert.ok(out.includes('/// @param[in] fd File descriptor.\n/// @param[out] buf Target.\n/// @param len'), out);
});

test('comment without entries: entries go before the closing line', () => {
  const { out } = run(`
/**
 * @brief Add two numbers.
 */
int add(int a, int b);`);
  assert.ok(out.includes(' * @brief Add two numbers.\n *\n * @param a\n * @param b\n */'), out);
});

test('one-line comment grows into a block', () => {
  const { out } = run(`
/** Add two numbers. */
int add(int a, int b);`);
  assert.ok(out.startsWith('/**\n * Add two numbers.\n *\n * @param a\n * @param b\n */'), out);
});

test('nothing to change: byte for byte and changed=false; idempotent', () => {
  const src = `
/**
 * @brief Add.
 *
 * Longer text with \`code\` and a list:
 * - one
 * @param a First.
 * @param b Second.
 * @return int Sum.
 * @note Thread-safe.
 */
int add(int a, int b);`;
  const { r, out, lines } = run(src);
  assert.equal(r.changed, false);
  assert.equal(out, lines.join('\n'));
  const once = run(`
/** @brief X.
 * @param a A.
 */
int add(int a, int b);`);
  const twice = run('\n' + once.out);
  assert.equal(twice.r.changed, false);
});

test('indented member function and stale detection', () => {
  const src = `
class A {
  /**
   * @brief Resize.
   * @param w Width.
   */
  void resize(int w, int h);
};`;
  const lines = L(src);
  const decl = parseDeclaration(lines, 5);
  assert.equal(isStale(lines, decl), true);
  const r = syncComment(lines, decl);
  assert.deepEqual(r.lines, ['  /**', '   * @brief Resize.', '   * @param w Width.', '   * @param h', '   */']);
  const ok = L(`
/**
 * @brief Only a summary.
 */
int g(int a);`);
  assert.equal(isStale(ok, parseDeclaration(ok, 3)), false, 'summary-only comments are not flagged');
  assert.equal(syncComment(L('int g(int a);'), parseDeclaration(['int g(int a);'], 0)), null);
});

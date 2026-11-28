'use strict';
// Output must match doxdocgen's defaults line for line (so switching users get the same comments).
const test = require('node:test');
const assert = require('node:assert/strict');
const { parseDeclaration } = require('../src/cparse');
const f = require('../src/format');

const B = (src, o) => f.build(parseDeclaration(src.split('\n'), 0), o).join('\n');

test('function: brief, empty, params, return with type', () => {
  assert.equal(B('int add(int a, int b);'), '/**\n * @brief\n *\n * @param a\n * @param b\n * @return int\n */');
});

test('void: no @return; bool: true/false', () => {
  assert.equal(B('void f(int a);'), '/**\n * @brief\n *\n * @param a\n */');
  assert.equal(B('bool ok() const;'), '/**\n * @brief\n *\n * @return true\n * @return false\n */');
});

test('smart text for ctor, dtor, getter, setter, factory', () => {
  assert.ok(B('explicit Widget(int w);').includes('@brief Construct a new Widget object'));
  assert.ok(B('Widget::~Widget() {').includes('@brief Destroy the Widget object'));
  assert.ok(B('int getFrameCount() const;').includes('@brief Get the Frame Count object'));
  assert.ok(B('void set_speed(int v);').includes('@brief Set the speed object'));
  assert.ok(B('std::unique_ptr<Engine> createEngine();').includes('@brief Create a Engine object'));
  assert.equal(B('int getFrameCount() const;', { generateSmartText: false }).split('\n')[1], ' * @brief');
});

test('templates, macros, types', () => {
  assert.equal(B('template<typename T>\nT twice(T v);'), '/**\n * @brief\n *\n * @tparam T\n * @param v\n * @return T\n */');
  assert.equal(B('#define SQR(x) ((x)*(x))'), '/**\n * @brief\n *\n * @param x\n */');
  assert.equal(B('class Engine {'), '/**\n * @brief\n */');
});

test('doxdocgen settings are honored', () => {
  const o = { firstLine: '', commentPrefix: '/// ', lastLine: '', briefTemplate: '\\brief {text}', paramTemplate: '\\param[in] {param} ', returnTemplate: '\\return ', order: ['brief', 'param', 'return'] };
  assert.equal(B('int f(int a);', o), '/// \\brief\n/// \\param[in] a\n/// \\return');
  assert.equal(B('int f(int a);', { includeTypeAtReturn: false }).split('\n').pop(), ' */');
  assert.ok(B('int f(int a);', { includeTypeAtReturn: false }).includes(' * @return\n'));
});

test('snippet tab stops', () => {
  const s = f.build(parseDeclaration(['explicit Widget(int w);'], 0), {}, { snippet: true, indent: '  ' });
  assert.deepEqual(s, ['  /**', '   * @brief ${1:Construct a new Widget object}', '   *', '   * @param w ${2}', '   */']);
});

test('file header', () => {
  const out = f.render(f.fileContentLines('main.cpp', {}, new Date(2026, 10, 28))).join('\n');
  assert.equal(out, '/**\n * @file main.cpp\n * @author your name (you@domain.com)\n * @brief\n * @version 0.1\n * @date 2026-11-28\n *\n * @copyright Copyright (c) 2026\n */');
});

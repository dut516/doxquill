// Integration tests inside a real VS Code (workspace: tests/fixtures, which has a doxdocgen setting).
'use strict';
const assert = require('assert');
const vscode = require('vscode');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, ms = 4000) => { const end = Date.now() + ms; while (Date.now() < end) { if (fn()) return true; await sleep(100); } return false; };

// Empty slots keep a trailing space (like doxdocgen) so typing can start right away; compare without it.
const textOf = (ed) => ed.document.getText().replace(/[ \t]+$/gm, '');

async function openCpp(text) {
  const doc = await vscode.workspace.openTextDocument({ language: 'cpp', content: text });
  return vscode.window.showTextDocument(doc);
}

async function run() {
  const ext = vscode.extensions.all.find((e) => e.packageJSON.name === 'doxquill');
  const api = (await ext.activate())._test;
  const results = [];
  const check = async (name, fn) => { try { await fn(); results.push(`ok   ${name}`); } catch (e) { results.push(`FAIL ${name}: ${e.message}`); } };

  await check('typing /** and Enter above a function expands the comment', async () => {
    const ed = await openCpp('\nint add(int a, int b);\n');
    ed.selection = new vscode.Selection(0, 0, 0, 0);
    await vscode.commands.executeCommand('type', { text: '/**' });
    await vscode.commands.executeCommand('type', { text: '\n' });
    assert.ok(await until(() => ed.document.getText().includes('@param b')), JSON.stringify(ed.document.getText()));
    await sleep(200);
    await vscode.commands.executeCommand('leaveSnippet');
    assert.equal(textOf(ed), '/**\n * @brief\n *\n * @param a\n * @param b\n * @returns int\n */\nint add(int a, int b);\n', 'uses doxdocgen.generic.returnTemplate from the workspace');
  });

  await check('Enter expansion: constructor smart text, indented member, cursor in brief', async () => {
    const ed = await openCpp('class W {\n  \n  explicit W(int w);\n};\n');
    ed.selection = new vscode.Selection(1, 2, 1, 2);
    await vscode.commands.executeCommand('type', { text: '/**' });
    await vscode.commands.executeCommand('type', { text: '\n' });
    assert.ok(await until(() => ed.document.getText().includes('@param w')), JSON.stringify(ed.document.getText()));
    await sleep(200);
    const sel = ed.document.getText(ed.selection);
    await vscode.commands.executeCommand('leaveSnippet');
    assert.equal(sel, 'Construct a new W object', 'smart text is selected for overwriting');
    assert.ok(textOf(ed).startsWith('class W {\n  /**\n   * @brief Construct a new W object\n   *\n   * @param w\n   */\n  explicit W(int w);'), JSON.stringify(ed.document.getText()));
  });

  await check('/** + Enter at the top of a file writes a file header', async () => {
    const ed = await openCpp('\n#include <vector>\n');
    ed.selection = new vscode.Selection(0, 0, 0, 0);
    await vscode.commands.executeCommand('type', { text: '/**' });
    await vscode.commands.executeCommand('type', { text: '\n' });
    assert.ok(await until(() => ed.document.getText().includes('@file')), JSON.stringify(ed.document.getText()));
    await vscode.commands.executeCommand('leaveSnippet');
    assert.ok(/@date \d{4}-\d{2}-\d{2}/.test(ed.document.getText()));
  });

  await check('command generates above a template function (above the template line)', async () => {
    const ed = await openCpp('template <typename T>\nT clamp(T v, T lo, T hi);\n');
    ed.selection = new vscode.Selection(1, 3, 1, 3);
    await vscode.commands.executeCommand('doxquill.generate');
    await sleep(300);
    await vscode.commands.executeCommand('leaveSnippet');
    assert.ok(textOf(ed).startsWith('/**\n * @brief\n *\n * @tparam T\n * @param v\n * @param lo\n * @param hi\n * @returns T\n */\ntemplate <typename T>'), JSON.stringify(ed.document.getText()));
  });

  await check('lightbulb updates a comment after a rename + new parameter, text kept', async () => {
    const ed = await openCpp('/**\n * @brief Scale a vector.\n * @param v The vector, modified in place.\n */\nvoid scale(Vec& vec, float factor);\n');
    const actions = await vscode.commands.executeCommand('vscode.executeCodeActionProvider', ed.document.uri, new vscode.Range(4, 0, 4, 0));
    const fix = actions.find((a) => a.title.includes('Doxquill'));
    assert.ok(fix, 'code action missing');
    await vscode.commands.executeCommand(fix.command.command, ...fix.command.arguments);
    await sleep(300);
    assert.equal(ed.document.getText(), '/**\n * @brief Scale a vector.\n * @param vec The vector, modified in place.\n * @param factor\n */\nvoid scale(Vec& vec, float factor);\n');
    const after = await vscode.commands.executeCommand('vscode.executeCodeActionProvider', ed.document.uri, new vscode.Range(4, 0, 4, 0));
    assert.ok(!after.some((a) => a.title.includes('Doxquill')), 'lightbulb gone once in sync');
  });

  await check('Pro: whole-file update is gated, then works with a license', async () => {
    const ed = await openCpp('/**\n * @param a A.\n */\nint f(int a, int b);\n\n/// @param x X.\nvoid g(int y);\n');
    const orig = vscode.window.showInformationMessage;
    let asked = '';
    vscode.window.showInformationMessage = async (m) => { asked = m; return undefined; };
    try { await vscode.commands.executeCommand('doxquill.syncFile'); } finally { vscode.window.showInformationMessage = orig; }
    assert.ok(/Pro/.test(asked), asked);
    await api.state.update('doxquill.license', { key: 'TEST', activationId: 'x', status: 'granted', checkedAt: Date.now() });
    await vscode.commands.executeCommand('doxquill.syncFile');
    await sleep(300);
    assert.equal(ed.document.getText(), '/**\n * @param a A.\n * @param b\n */\nint f(int a, int b);\n\n/// @param y X.\nvoid g(int y);\n');
  });

  await check('workspace report counts missing comments', async () => {
    const r = await api.report(api.license);
    assert.ok(r.missing >= 1, JSON.stringify(r));
  });

  console.log('\n' + results.join('\n') + '\n');
  if (results.some((r) => r.startsWith('FAIL'))) throw new Error('some tests failed');
}

module.exports = { run };

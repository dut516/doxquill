# Doxquill – Doxygen Comments for C/C++

Type `/**` above a C, C++ or CUDA function and press **Enter**: `@brief`, `@tparam`, `@param` and `@return` appear, ready to fill in. Change the signature later and the comment follows — your own text is never touched.

![Doxquill: type /** and press Enter, get a Doxygen comment, and keep it in sync when parameters change](images/demo.png)

Free and open source (MIT) · free features run offline · no account · no telemetry · [source and issues](https://github.com/dut516/doxquill)

**Coming from doxdocgen ("Doxygen Documentation Generator")?** Doxquill produces the same comments and **reads your existing `doxdocgen.*` settings as they are** — templates, comment markers, order, smart text, file header. doxdocgen's last release was February 2022; Doxquill is actively released. To switch: install Doxquill, disable doxdocgen, keep typing `/**`.

Listed on the official Doxygen site under [editor add-ons](https://www.doxygen.nl/helpers.html#doc_editoraddons).

## Free

- **`/**` + Enter** expands the comment above functions, methods, constructors, operators, templates, macros, classes, structs and enums. At the top of a file it writes a file header (`@file`, `@author`, `@date`, `@copyright`).
- **Tab through the blanks.** The cursor lands in `@brief`; Tab moves to each parameter.
- **Keeps comments in sync — new.** Changed a signature? A lightbulb appears on the declaration, or press `Ctrl+Alt+U`. New parameters are added in order, renamed parameters keep their description, reordered entries follow the code. Your text is never changed; entries for removed parameters are only deleted after you say so. Works with `/** */`, `/*! */`, `///` and `//!` comments, `@param` or `\param`, and `[in]`/`[out]` directions.
- Understands real-world C++: multi-line signatures, default arguments, templates and variadic packs, function pointers, arrays, `const`/`noexcept`/`override`/`= 0`, trailing return types, `operator()` and friends, constructor initializer lists, CUDA `__global__`, export macros like `MYLIB_API` and calling conventions like `WINAPI`.
- `Ctrl+Alt+D` (or right-click → *Generate Doxygen Comment*) with the cursor on a declaration.
- **Report** missing and out-of-date comments in the workspace (counts).
- No account, no network, nothing leaves your machine.

## Pro (one-time $9)

Free covers everyday use. Pro is a one-time license (up to 3 devices) for working on many comments at once; AI runs on your own Anthropic key or a local Ollama model, so there is no AI subscription from us.

- **AI descriptions.** `Ctrl+Alt+Shift+D` fills in the brief and every parameter from the function's code, keeping your comment format. Use your **own Anthropic API key** or a **local model through Ollama** — then your code never leaves your computer.
- **Update a whole file** — every out-of-date comment at once.
- **Full report** with file and line for each missing or out-of-date comment.

## Settings

Your `doxdocgen.*` settings are used as they are. Doxquill-specific:

| Setting | Default | |
|---|---|---|
| `doxquill.generateOnEnter` | `true` | expand on `/**` + Enter |
| `doxquill.tagStyle` | `@` | `@param` or `\param` (Qt style) for new comments |
| `doxquill.sync.removeStaleEntries` | `ask` | entries for removed parameters: `ask`, `always`, `never` |
| `doxquill.ai.provider` | `anthropic` | or `ollama` |

You can also set any doxdocgen setting under the `doxquill.` prefix (for example `doxquill.generic.paramTemplate`) to override it.

## Privacy

Free features run entirely inside VS Code. Pro sends the selected declaration **only** to the AI provider you configured, and only when you run an AI command. The license key is checked with Polar (our payment provider) about once a week. No telemetry.

## Works in

VS Code, Cursor, Windsurf, VSCodium and other editors that use the VS Code extension API.

Korean UI included (한국어 메뉴 지원).

## Also from the same author

- **[Docquill – Python Docstring Generator](https://marketplace.visualstudio.com/items?itemName=sukyo.docquill)** — the same idea for Python (Google, NumPy, Sphinx).
- **[Tagtrail – TODO Tree, FIXME Highlights & Export](https://marketplace.visualstudio.com/items?itemName=sukyo.tagtrail)**

Not affiliated with the original doxdocgen project; thanks to its authors for the format this extension stays compatible with.

## License

MIT

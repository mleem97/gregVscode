const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { tmpdir } = require("node:os");
const { registerHooks } = require("node:module");
const { pathToFileURL, fileURLToPath } = require("node:url");

function host(t) {
  const root = fs.mkdtempSync(path.join(tmpdir(), "greg-host-"));
  const commands = {},
    events = {},
    documents = [],
    replies = [],
    tasks = [],
    notices = [],
    dialogs = [],
    picks = [];
  const uri = (f) => ({
    path: f,
    fsPath: f,
    scheme: "file",
    toString: () => pathToFileURL(f).href,
  });
  const folder = { uri: uri(root) };
  const ctx = {
    extensionUri: uri(process.cwd()),
    extensionPath: process.cwd(),
    subscriptions: [],
    globalStorageUri: uri(root),
    globalState: { get() {}, update() {} },
  };
  class Record {
    constructor(...args) {
      this.args = args;
    }
  }
  const workspace = {
    isTrusted: true,
    workspaceFolders: [folder],
    textDocuments: documents,
    getWorkspaceFolder: () => folder,
    getConfiguration: () => ({ get: (_, fallback) => fallback }),
    fs: { readFile: (u) => fs.readFileSync(u.fsPath) },
    openTextDocument: (spec) => {
      const file = typeof spec === "string" ? spec : spec.fsPath;
      if (file && documents.some((d) => d.uri.fsPath === file))
        return documents.find((d) => d.uri.fsPath === file);
      const languageId =
        spec.language ??
        (file.endsWith(".uxml")
          ? "greg-uxml"
          : file.endsWith(".uss")
            ? "greg-uss"
            : "json");
      const doc = {
        languageId,
        uri: uri(file || path.join(root, "untitled" + documents.length)),
        isUntitled: !file,
        text: spec.content ?? fs.readFileSync(file, "utf8"),
        version: 1,
        lineCount: 1,
        positionAt: (i) => i,
        offsetAt: (i) => i,
        lineAt: () => ({ range: { end: doc.text.length }, text: doc.text }),
        save: () => true,
        getText: () => doc.text,
      };
      documents.push(doc);
      return doc;
    },
    applyEdit: (edit) => {
      const d = documents.find((d) => d.uri === edit.uri);
      d.text = edit.text;
      d.version++;
      return true;
    },
  };
  for (const name of [
    "OpenTextDocument",
    "CloseTextDocument",
    "SaveTextDocument",
    "ChangeTextDocument",
    "ChangeConfiguration",
  ])
    workspace["onDid" + name] = () => ({});
  const window = {
    showOpenDialog: () => dialogs.shift(),
    showQuickPick: (list) => list[picks.shift()],
    showInputBox: (opts) => {
      assert(opts.validateInput(".."));
      assert.equal(opts.validateInput("demo"), null);
      return picks.shift();
    },
    showSaveDialog: () => dialogs.shift(),
    showErrorMessage: (m) => notices.push(m),
    showWarningMessage: (m) => notices.push(m),
    showInformationMessage: (m) => {
      notices.push(m);
      return m.startsWith("Build with") ? "Build Bundle" : undefined;
    },
    showTextDocument: (doc) => (window.activeTextEditor = { document: doc }),
    withProgress: (_, fn) =>
      fn(null, { onCancellationRequested: () => ({ dispose() {} }) }),
    createWebviewPanel: () => ({
      onDidDispose: (fn) => (events.dispose = fn),
      webview: {
        asWebviewUri: (v) => v,
        postMessage: (m) => replies.push(m),
        onDidReceiveMessage: (callback) => {
          events.receive = callback;
          return { dispose() {} };
        },
      },
    }),
  };
  const api = {
    workspace,
    window,
    ViewColumn: { Beside: 2 },
    DiagnosticSeverity: { Error: 0, Warning: 1, Information: 2 },
    CompletionItemKind: {},
    TaskScope: {},
    TaskRevealKind: {},
    EndOfLine: { CRLF: 2 },
    ProgressLocation: {},
    Uri: {
      file: uri,
      joinPath: (v, ...p) => uri(path.join(v.fsPath, ...p)),
      parse: (s) => uri(fileURLToPath(s)),
    },
    commands: {
      registerCommand: (id, fn) => (commands[id] = fn),
      executeCommand: (id) => commands[id](),
    },
    languages: {
      createDiagnosticCollection: () => ({ set() {}, clear() {}, delete() {} }),
      registerHoverProvider: (_, p) => (events.hover = p),
      registerCompletionItemProvider: (_, p) => (events.completion = p),
    },
    tasks: {
      registerTaskProvider: (_, p) => (events.task = p),
      executeTask: (t) => tasks.push(t),
    },
    WorkspaceEdit: class {
      replace(uri, range, text) {
        Object.assign(this, { uri, text });
      }
    },
  };
  for (const name of [
    "Range",
    "Diagnostic",
    "Task",
    "ProcessExecution",
    "MarkdownString",
    "Hover",
    "SnippetString",
    "CompletionItem",
  ])
    api[name] = Record;
  globalThis.mockHost = api;
  const hook = registerHooks({
    resolve(id, ctx, next) {
      return id === "vscode"
        ? { shortCircuit: true, url: "mock:host" }
        : next(id, ctx);
    },
    load(url, ctx, next) {
      return url === "mock:host"
        ? {
            shortCircuit: true,
            format: "commonjs",
            source: "module.exports=globalThis.mockHost",
          }
        : next(url, ctx);
    },
  });
  t.after(() => {
    hook.deregister();
    delete globalThis.mockHost;
    fs.rmSync(root, { recursive: true, force: true });
  });
  const ext = require("../out/src/extension");
  ext.activate(ctx);
  t.after(() => ext.deactivate());
  return {
    api,
    commands,
    events,
    workspace,
    window,
    uri,
    notices,
    tasks,
    dialogs,
    picks,
    root,
    replies,
  };
}

test("all extension commands, completion, mod scaffolds, task resolution and Builder bridge", async (t) => {
  const {
    commands,
    events,
    workspace,
    window,
    uri,
    notices,
    tasks,
    dialogs,
    picks,
    root,
    replies,
  } = host(t);
  const run = (key) => commands["gregcore." + key]();
  assert.deepEqual(
    Object.keys(commands).sort(),
    require("../package.json")
      .contributes.commands.map((c) => c.command)
      .sort(),
  );
  for (const line of ["x", "greg.", "greg.player."]) {
    const result = events.completion.provideCompletionItems(
      { lineAt: () => ({ text: line }) },
      { line: 0, character: line.length },
    );
    if (line === "greg.") assert(result.length);
  }
  for (const word of ["", "unknown", "greg.log"])
    events.hover.provideHover(
      { getWordRangeAtPosition: () => word, getText: () => word },
      {},
    );
  assert.deepEqual(events.task.provideTasks(), []);
  for (const def of [
    {},
    { path: "-x" },
    { path: "a", severityFloor: "bad" },
    { path: "b", rules: ["bad"] },
  ])
    assert.equal(events.task.resolveTask({ definition: def }), undefined);
  for (const def of [
    { path: "a" },
    { path: "a", fix: true, rules: ["GL001"], severityFloor: "info" },
  ])
    assert(events.task.resolveTask({ definition: def }));
  await run("greglintVersion");
  assert(tasks.at(-1).args[4].args[1].includes("--version"));
  dialogs.push([uri(root)]);
  await run("lintMod");
  for (const [name, id] of [
    ["Lua", "demo"],
    ["Js", "js"],
    ["Rust", "rust"],
    ["Lua", "demo"],
  ]) {
    dialogs.push([uri(root)]);
    picks.push(id);
    await run("new" + name + "Mod");
  }
  assert(notices.at(-1).includes("Scaffold failed"));
  for (const dir of ["js", "js", "missing"]) {
    dialogs.push([uri(path.join(root, dir))]);
    await run("setupJsIntelliSense");
  }
  assert(fs.existsSync(path.join(root, "js/jsconfig.json")));
  dialogs.push([uri(root)]);
  await run("auditMod");
  assert.match(notices.at(-1), /audit/);
  for (const cmd of [
    "createUssStyleSheet",
    "createUguiExample",
    "createImguiExample",
    "createUiToolkitLayout",
  ])
    await run(cmd);
  const send = async (type, data = {}) => {
    await events.receive({ type, id: "1".repeat(36), version: 1, ...data });
    return replies.at(-1);
  };
  for (const id of [0, 1]) {
    picks.push(id);
    await run("createVisualLayout");
    const msg = await send("ready");
    assert.equal(msg.format, "portable");
    assert((await send("save", { format: "portable", text: "{}" })).conflict);
    assert((await send("save", { format: "portable", text: msg.text })).ok);
    events.dispose();
  }
  picks.push(0);
  await run("createGregFullscreenLayout");
  assert.equal((await send("ready")).format, "uxml");
  for (const type of [
    "previewThemeArtwork",
    "previewTemplates",
    "previewLinkedStyles",
    "previewImages",
    "chooseUguiImage",
  ]) {
    await send(type, { sources: [], backgrounds: [] });
    await send(type, { version: 0 });
    await send(type, { id: "invalid" });
  }
  assert((await send("validateGregCore")).issues.length);
  assert(
    (await send("validateGregCore", { revision: 1, requestId: 1, layout: {} }))
      .issues.length,
  );
  assert.equal(
    (await send("exportCode", { target: "bogus" })).type,
    "exportError",
  );
  assert.equal(
    (
      await send("exportCode", {
        target: "ugui",
        layout: { type: "Panel", children: [] },
      })
    ).type,
    "exported",
  );
  assert((await send("saveStyle", { text: "" })).missing);
  const stylesheet = path.join(root, "MainMenu.uss");
  fs.writeFileSync(stylesheet, ".root{}");
  dialogs.push([uri(stylesheet)]);
  await send("chooseStyle");
  const saved = await send("saveStyle", {
    text: ".root{color:red;}",
    generation: 1,
  });
  assert(saved.ok, JSON.stringify(saved));
  assert((await send("saveStyle", { text: "", generation: 1 })).conflict);
  for (const data of [
    { format: "portable" },
    { format: "uxml", text: "{}" },
    { format: "uxml", version: 0 },
  ])
    assert((await send("save", { text: "", ...data })).conflict);
  assert((await send("save", { format: "uxml", text: "<UXML/>" })).ok);
  events.dispose();
  workspace.isTrusted = false;
  await run("exportUiThemeBuildRequest");
  await run("buildUiGameBundle");
  assert.match(notices.at(-1), /trusted/);
  workspace.isTrusted = true;
  const screens = path.join(root, "Screens");
  fs.cpSync("templates/gregui-runtime", screens, { recursive: true });
  for (const name of ["MainMenu", "Workspace"])
    fs.writeFileSync(path.join(screens, name + ".uss"), ".root{}");
  for (let i = 0; i < 2; i++) {
    dialogs.push([uri(screens)], uri(path.join(root, "request.json")));
    picks.push(0);
    await run("exportUiThemeBuildRequest");
  }
  assert(
    fs.existsSync(path.join(root, "request.json")),
    JSON.stringify(notices),
  );
  assert.match(notices.at(-1), /new file name/);
  await run("buildUiGameBundle");
  dialogs.push([uri(screens)], [uri(screens)]);
  picks.push(1);
  await run("exportUiThemeBuildRequest");
  assert(!fs.existsSync(path.join(screens, "gregcore-theme.gregui-build.json")));
  const firstBuild = run("buildUiGameBundle");
  await run("buildUiGameBundle");
  await firstBuild;
  assert.match(notices.at(-1), /already in progress/);
  if (process.platform !== "win32") {
    const editor = require("./build.test.cjs")(root);
    const asset = path.join(root, "Assets/example.prefab");
    fs.mkdirSync(path.dirname(asset));
    fs.writeFileSync(asset, "example");
    fs.mkdirSync(path.join(root, "ProjectSettings"));
    fs.writeFileSync(
      path.join(root, "ProjectSettings/ProjectVersion.txt"),
      "m_EditorVersion: 6000.4.12f1",
    );
    for (const kind of [0, 1]) {
      picks.push(kind, 0);
      dialogs.push([uri(root)]);
      if (kind)
        dialogs.push([uri(asset)], uri(path.join(root, "sample.bundle")));
      dialogs.push([uri(editor)]);
      await run("buildUiGameBundle");
      assert.equal(notices.at(-1), "GregUI bundle build finished.");
    }
    assert(fs.existsSync(path.join(root, "sample.bundle")));
    picks.push(0, 0);
    dialogs.push([uri(root)], [uri(editor)]);
    const before = notices.length;
    window.withProgress = (_, build) => build(null, {
      isCancellationRequested: true,
      onCancellationRequested(callback) {
        callback();
        return { dispose() {} };
      },
    });
    await run("buildUiGameBundle");
    assert(!notices.slice(before).includes("GregUI bundle build finished."));
  }
  const layout = path.join(root, "Panel.uxml");
  const text =
    '<UXML><Style src="Panel.uss"/><Style src="Missing.uss"/><Image src="icon.svg"/></UXML>';
  fs.writeFileSync(layout, text);
  fs.writeFileSync(path.join(root, "Panel.uss"), ".foo{}");
  fs.writeFileSync(path.join(root, "Huge.uss"), " ".repeat(512001));
  const panel = workspace.openTextDocument(layout);
  window.showTextDocument(panel);
  await run("openUiBuilder");
  assert.equal((await send("ready")).text, text);
  assert.equal((await send("chooseStyle")).type, "styleCancelled");
  for (const name of ["Panel.uxml", "Missing.uss", "Huge.uss"]) {
    dialogs.push([uri(path.join(root, name))]);
    assert.equal((await send("chooseStyle")).type, "styleError");
  }
  for (const source of [null, "Wrong.uss", "Missing.uss"])
    assert.equal(
      (await send("chooseLinkedStyle", { source })).type,
      "styleError",
    );
  await send("previewLinkedStyles");
  await send("previewImages", { sources: ["icon.svg", null], backgrounds: [] });
  await send("chooseLinkedStyle", { source: "Panel.uss" });
  await send("ready");
  const apply = workspace.applyEdit;
  const save = { text, format: "uxml" };
  const style = { text: ".foo{color:red;}", generation: 1 };
  panel.eol = 2;
  assert(
    (await send("save", { ...save, text: "\n".repeat(300000) })).oversized,
  );
  for (const fn of [
    () => false,
    () => {
      throw Error("denied");
    },
  ]) {
    workspace.applyEdit = fn;
    assert(!(await send("save", save)).ok);
    assert(!(await send("saveStyle", style)).ok);
  }
  workspace.applyEdit = apply;
  assert((await send("saveStyle", style)).ok);
  panel.save = () => false;
  assert((await send("save", save)).diskSaveFailed);
  panel.isClosed = true;
  assert((await send("save", save)).conflict);
  panel.text = " ".repeat(512001);
  assert.equal((await send("ready")).type, "error");
  events.dispose();
});

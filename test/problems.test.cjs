const { test } = require("node:test");
const assert = require("node:assert/strict");
const { registerHooks } = require("node:module");
const { setTimeout: delay } = require("node:timers/promises");

test("Problems track open documents, typing, saves, config changes and disposal", async (t) => {
  const entries = new Map(),
    events = {};
  let enabled = true,
    text = "void OnGUI(){}";
  const doc = {
    uri: "file:///Demo.cs",
    languageId: "csharp",
    lineAt: () => ({ range: { end: 0 } }),
    offsetAt: () => text.length,
    positionAt: (i) => i,
    getText: () => text,
  };
  const ctx = { subscriptions: [] };
  const workspace = {
    textDocuments: [doc],
    getConfiguration: () => ({ get: () => enabled }),
  };
  for (const name of [
    "OpenTextDocument",
    "CloseTextDocument",
    "SaveTextDocument",
    "ChangeTextDocument",
    "ChangeConfiguration",
  ])
    workspace["onDid" + name] = (cb) => {
      events[name] = cb;
      return { dispose() {} };
    };
  globalThis.testVS = {
    workspace,
    languages: {
      createDiagnosticCollection: () => ({
        ...entries,
        delete: (k) => entries.delete(k),
        set: (k, v) => entries.set(k, v),
        dispose: () => entries.clear(),
      }),
    },
    DiagnosticSeverity: { Warning: 1 },
    Range: class {
      constructor(start, end) {
        Object.assign(this, { start, end });
      }
    },
    Diagnostic: class {
      constructor(range, message, severity) {
        Object.assign(this, { range, message, severity });
      }
    },
  };
  const hook = registerHooks({
    resolve(id, ctx, next) {
      return id === "vscode"
        ? {
            shortCircuit: true,
            url: "data:text/javascript,export default globalThis.testVS",
          }
        : next(id, ctx);
    },
    load(url, ctx, next) {
      if (url === "data:text/javascript,export default globalThis.testVS")
        return {
          shortCircuit: true,
          format: "commonjs",
          source: "module.exports=globalThis.testVS",
        };
      return next(url, ctx);
    },
  });
  t.after(() => {
    hook.deregister();
    delete globalThis.testVS;
  });
  require("../out/src/problems").registerProblems(ctx);
  const hits = () => entries.get(doc.uri);
  assert.equal(hits()[0].code, "GL002");
  assert.equal(hits()[0].range.start, 5);
  events.OpenTextDocument({
    ...doc,
    languageId: "log",
    fileName: "Latest.log",
  });
  assert.deepEqual(hits(), []);
  events.ChangeTextDocument({ document: { languageId: "json" } });
  text = "";
  events.ChangeTextDocument({ document: doc });
  await delay(240);
  assert.deepEqual(hits(), []);
  text = "QualitySettings.SetQualityLevel(0);";
  events.SaveTextDocument(doc);
  assert.equal(hits()[0].source, "GregLint · Unity");
  text = "<ui:DropdownField/>";
  events.OpenTextDocument({ ...doc, languageId: "greg-uxml" });
  assert.equal(hits()[0].code, "GM105");
  enabled = false;
  events.ChangeConfiguration({ affectsConfiguration: () => false });
  assert.equal(hits().length, 1);
  events.ChangeConfiguration({ affectsConfiguration: () => true });
  assert.equal(hits(), undefined);
  enabled = true;
  text = "x".repeat(512001);
  events.OpenTextDocument(doc);
  assert.equal(hits(), undefined);
  events.OpenTextDocument({ ...doc, languageId: "json" });
  events.ChangeTextDocument({ document: doc });
  events.CloseTextDocument(doc);
  events.ChangeTextDocument({ document: doc });
  ctx.subscriptions.forEach((s) => s.dispose());
  await delay(230);
  assert.equal(entries.size, 0);
});

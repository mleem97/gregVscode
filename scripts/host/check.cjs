const vscode = require("vscode");
const assert = require("node:assert/strict");
const { setTimeout: delay } = require("node:timers/promises");

exports.run = async () => {
  const ext = vscode.extensions.getExtension("mleem97.gregcore-vscode");
  assert(ext);
  await ext.activate();
  const commands = await vscode.commands.getCommands(true);
  for (const entry of ext.packageJSON.contributes.commands)
    assert(commands.includes(entry.command), entry.command);
  const cases = [
    [
      "csharp",
      `class Mod : GregMod {
    public override void OnUpdate() {}
    public void OnGUI() { QualitySettings.SetQualityLevel(0); }
    [HarmonyPrefix] static int Prefix() => 5;
    void Start() { GregModActivationService.Activate(path); new DynamicMethod("demo"); new DropdownField(); }
    public override void OnApplicationStart() {}
    }`,
      ["GL001", "GL002", "GL006", "GM101", "GM102", "GM103", "GM104", "GM105"],
    ],
    ["greg-uxml", "<ui:DropdownField/>", ["GM105"]],
  ];
  for (const [language, content, codes] of cases) {
    const doc = await vscode.workspace.openTextDocument({ language, content });
    const editor = await vscode.window.showTextDocument(doc);
    const current = () =>
      vscode.languages
        .getDiagnostics(doc.uri)
        .filter((d) => d.source?.startsWith("GregLint"));
    await delay(500);
    assert.deepEqual(
      current()
        .map((d) => d.code)
        .sort(),
      codes,
    );
    for (const hit of current()) assert.match(doc.getText(hit.range), /^\w+$/);
    await editor.edit((builder) =>
      builder.delete(
        new vscode.Range(doc.positionAt(0), doc.positionAt(content.length)),
      ),
    );
    await delay(500);
    assert.deepEqual(current(), []);
  }
};

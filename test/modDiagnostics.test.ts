import { test } from "node:test";
import assert from "node:assert/strict";
import { inspectMod, inspectRuntime, inspectUxml } from "../src/modDiagnostics";

test("source hints identify exact C# ranges for all mod profiles", () => {
  const text = `// 🚀 CRLF\r
class Mod : gregCore.PublicApi.GregMod {
 public override void OnUpdate() {}
 void OnGUI() { UnityEngine.QualitySettings.SetQualityLevel(0); }
 [HarmonyLib.HarmonyPrefixAttribute] private static int Before() => 5;
 void Start() { GregModActivationService.Activate(path); new System.Reflection.Emit.DynamicMethod("x"); }
}
class Entry : MelonMod {
 public override void OnApplicationStart() {}
 public override void OnUpdate() {}
}`;
  assert.deepEqual(
    inspectMod(text).map((d) => [d.code, text.slice(d.start, d.end)]),
    [
      ["GM102", "OnUpdate"],
      ["GL002", "OnGUI"],
      ["GL001", "SetQualityLevel"],
      ["GM103", "int"],
      ["GL006", "GregModActivationService"],
      ["GM104", "DynamicMethod"],
      ["GM101", "OnApplicationStart"],
    ],
  );
});

test("comments, literals, unrelated callbacks and valid prefixes are quiet", () => {
  for (const text of [
    "// void OnGUI()",
    "/* void OnGUI() */",
    "/* void OnGUI()",
    '@"a""void OnGUI()"',
    '"escaped \\" void OnGUI()"',
    "'x'",
    '"""void OnGUI()"""',
    '"unfinished\n',
    "override void OnUpdate()",
    "class X : GregMod { public override void OnUpdate(float dt) {} }",
    "[HarmonyPrefix] static bool Prefix() => true;",
    "QualitySettings.GetQualityLevel();",
    "new DynamicMethod(".padEnd(512001),
  ])
    assert.deepEqual(inspectMod(text), [], text.slice(0, 40));
  assert.equal(inspectMod("void OnGUI(){} ".repeat(201)).length, 200);
});

test("runtime profile distinguishes Melon callbacks from stripped Unity controls", () => {
  assert.deepEqual(inspectMod("public override void OnGUI() {}"), []);
  assert.deepEqual(
    inspectMod(
      "new DropdownField(); new UnityEngine.UIElements.PopupField<int>();",
    ).map((hit) => hit.code),
    ["GM105", "GM105"],
  );
  const text =
    '<!-- <DropdownField/> --><![CDATA[<PopupField/>]]><ui:DropdownField/><PopupField id="x"/>';
  assert.deepEqual(
    inspectUxml(text).map((hit) => text.slice(hit.start, hit.end)),
    ["DropdownField", "PopupField"],
  );
});

test("runtime errors identify the failing API without echoing paths or log payloads", () => {
  const report = [
    "[gregCore] Doctor: UNSUPPORTED_GAME_BUILD",
    '{"Status": "UNSUPPORTED_GAME_BUILD"}',
    "[MelonLoader.Bootstrap] Failed to load NativeHost from: private",
    "[MelonLoader.Bootstrap] Wine has disabled mscoree.",
    "HarmonyLib.HarmonyException: private",
    "Undefined target method for patch method ...",
    "GREG_UI_PROBE TYPEFAIL PopupField",
    "System.TypeLoadException",
    "System.MissingMethodException",
  ].join("\r\n");
  const hits = inspectRuntime(report);
  assert.deepEqual(
    hits.map((hit) => hit.code),
    [
      "GR201",
      "GR201",
      "GR202",
      "GR202",
      "GR203",
      "GR203",
      "GR204",
      "GR204",
      "GR204",
    ],
  );
  assert(hits.every((hit) => !hit.message.includes("private")));
  assert.equal(inspectRuntime("HarmonyException ".repeat(201)).length, 200);
  assert.deepEqual(inspectRuntime("GREG_ACCEPT PASS Unity OnGUI"), []);
});

test("Harmony diagnostic selects the return type even after internal", () => {
  const source = "[HarmonyPrefix] internal static int Prefix() => 1;";
  const [hit] = inspectMod(source);
  assert.equal(hit.start, source.indexOf("int Prefix"));
});

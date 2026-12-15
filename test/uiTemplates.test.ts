import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { GREGCORE_RUNTIME_SCREENS } from "../src/uiTemplates.js";

describe("GregCore runtime UXML starters", () => {
  it("includes a package stylesheet link and binding root for each shipped layout", () => {
    const expected = new Map([
      ["MainMenu.uxml", "main-menu"], ["PauseMenu.uxml", "pause-menu"], ["Onboarding.uxml", "onboarding"],
      ["SettingsHub.uxml", "hub-body"], ["ShortcutHud.uxml", "greg-hud"],
    ]);
    assert.deepEqual(GREGCORE_RUNTIME_SCREENS.map(screen => screen.file), [...expected.keys()]);
    for (const { file } of GREGCORE_RUNTIME_SCREENS) {
      const source = readFileSync(`templates/gregui-runtime/${file}`, "utf8");
      const style = file === "ShortcutHud.uxml" || file === "SettingsHub.uxml" ? "Workspace" : "MainMenu";
      assert.match(source, /<ui:UXML xmlns:ui="UnityEngine\.UIElements">/);
      assert.match(source, new RegExp(`<Style src="/Packages/com\\.gregframework\\.ui/Runtime/Screens/${style}\\.uss"\\s*/>`), file);
      assert.ok(source.includes(`name="${expected.get(file)}"`), file);
      assert.doesNotMatch(source, /scale-mode="StretchToFill"/);
    }
  });
});

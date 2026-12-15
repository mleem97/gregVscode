import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { validateGregCoreLayout } from "../src/uiCompatibility.js";
const check = (layout: unknown) => validateGregCoreLayout(layout, 1_024);

const ns = "UnityEngine.UIElements";
type TestNode = { type: string; namespaceURI: string; attributes: Record<string, string>; children: unknown[] };
const node = (type: string, name = "", children: unknown[] = [], attributes: Record<string, string> = {}, namespaceURI = ns): TestNode => ({
  type, namespaceURI, attributes: { ...attributes, ...(name ? { name } : {}) }, children,
});
const style = (file = "MainMenu.uss") => node("Style", "", [], { src: `/Packages/com.gregframework.ui/Runtime/Screens/${file}` }, "");
const button = (name: string) => node("Button", name, [], { text: name });
function startLayout() {
  const actions = node("VisualElement", "start-actions", ["continue", "new-game", "load-game", "multiplayer", "settings", "mods", "quit"].map(button));
  const page = node("VisualElement", "page-content");
  return node("UXML", "", [style(), node("VisualElement", "main-menu", [
    node("Image", "start-logo", [], { source: "/Packages/com.gregframework.ui/Runtime/Art/start-logo.png", "scale-mode": "ScaleToFit" }),
    node("ScrollView", "screen-scroll", [actions, page], { mode: "Vertical" }),
    node("Label", "game-status"), node("VisualElement", "menu-music"), node("Button", "language", [], { text: "Language", "icon-image": "/Packages/com.gregframework.ui/Runtime/Art/language-icon.png" }),
  ])]);
}
function pauseLayout() {
  const actions = node("VisualElement", "pause-actions", ["resume", "save-game", "load-game", "settings", "tutorials", "system", "stock-pause"].map(button));
  const page = node("VisualElement", "pause-system-content");
  return node("UXML", "", [style(), node("VisualElement", "pause-menu", [node("ScrollView", "screen-scroll", [actions, page], { mode: "Vertical" })])]);
}
function onboardingLayout() {
  return node("UXML", "", [style(), node("VisualElement", "onboarding", [node("ScrollView", "screen-scroll", [
    node("Image", "onboarding-video"), node("Label", "onboarding-body"), node("Label", "onboarding-notice"),
    node("VisualElement", "actions", ["onboarding-ok", "onboarding-skip", "onboarding-stock"].map(button)),
  ], { mode: "Vertical" })])]);
}
function workspaceLayout() {
  const brand = node("VisualElement", "hub-brand", [
    node("Image", "", [], { source: "/Packages/com.gregframework.ui/Runtime/Art/greg-mark.png", "scale-mode": "ScaleToFit" }),
  ]);
  const body = node("VisualElement", "hub-body", [
    node("VisualElement", "SettingsSidebar", [node("ScrollView", "SettingsSidebarScroll")]),
    node("VisualElement", "", [
      node("VisualElement", "SettingsPageHeader", [node("Label", "SettingsPageTitle")]),
      node("ScrollView", "SettingsContentScroll"),
    ]),
  ]);
  return node("UXML", "", [style("Workspace.uss"), brand, body]);
}

describe("GregCore fullscreen contract", () => {
  it("accepts a start screen with every required control and branch", () => {
    assert.deepEqual(check(startLayout()), []);
  });

  it("accepts recognized screen roots inside a supported wrapper", () => {
    const layout = startLayout();
    const wrapped = { ...layout, children: [layout.children[0], node("VisualElement", "wrapper", [layout.children[1]])] };
    assert.deepEqual(check(wrapped), []);
  });

  it("accepts the pause and onboarding screen contracts", () => {
    assert.deepEqual(check(pauseLayout()), []);
    assert.deepEqual(check(onboardingLayout()), []);
  });

  it("accepts the F1 workspace and empty pointer-transparent HUD slot", () => {
    assert.deepEqual(check(workspaceLayout()), []);
    assert.deepEqual(check(node("UXML", "", [style("Workspace.uss"),
      node("VisualElement", "greg-hud", [], { "picking-mode": "Ignore" })])), []);
  });

  it("reports when a bundle source file contains the wrong valid screen", () => {
    const issues = validateGregCoreLayout(startLayout(), 1_024, "hub-body");
    assert.ok(issues.some(message => message.includes("requires the hub-body screen")));
  });

  it("reports workspace slot errors, stretched images and mismatched stylesheets", () => {
    const layout = workspaceLayout();
    const brand = layout.children[1] as TestNode;
    (brand.children[0] as TestNode).attributes["scale-mode"] = "StretchToFill";
    layout.children[0] = style();
    const body = layout.children[2] as TestNode;
    (body.children[0] as TestNode).children.length = 0;
    const issues = check(layout);
    assert.ok(issues.some(message => message.includes("SettingsSidebarScroll")));
    assert.ok(issues.some(message => message.includes("Workspace.uss")));
    assert.ok(issues.some(message => message.includes("proportional Image sizing")));
  });

  it("requires the HUD slot to be empty, alone and ignore pointer picking", () => {
    const layout = node("UXML", "", [style("Workspace.uss"),
      node("VisualElement", "wrapper", [
        node("VisualElement", "greg-hud", [node("Label")], { "picking-mode": "Position" }),
      ])]);
    assert.ok(check(layout).some(message => message.includes("picking-mode Ignore")));
  });

  it("reports missing required controls and misplaced buttons", () => {
    const layout = startLayout();
    const main = layout.children[1] as ReturnType<typeof node>;
    const scroll = main.children[1] as ReturnType<typeof node>;
    const actions = scroll.children[0] as { children: unknown[] };
    const page = scroll.children[1] as { children: unknown[] };
    page.children.push(actions.children.pop());
    const issues = check(layout);
    assert.ok(issues.some(message => message.includes("quit")));
    assert.ok(issues.some(message => message.includes("quit must be inside start-actions")));
  });

  it("rejects wrong namespace, unsupported runtime syntax and hostile-sized trees", () => {
    const wrongNamespace = startLayout();
    wrongNamespace.namespaceURI = "urn:other";
    assert.ok(check(wrongNamespace).some(message => message.includes("UnityEngine.UIElements")));
    const unsupported = startLayout();
    const main = unsupported.children[1] as ReturnType<typeof node>;
    ((main.children[1] as ReturnType<typeof node>).children[0] as ReturnType<typeof node>).children.push(node("Toggle", "unsupported"));
    assert.ok(check(unsupported).some(message => message.includes("fullscreen element set")));
    const externalAsset = startLayout();
    const externalMain = externalAsset.children[1] as ReturnType<typeof node>;
    (externalMain.children[0] as ReturnType<typeof node>).attributes.source = "../../outside.png";
    assert.ok(check(externalAsset).some(message => message.includes("Image.source")));
    assert.ok(check({ ...startLayout(), children: Array(385).fill(node("Label")) }).length > 0);
  });

  it("rejects impossible local names and invalid source lengths", () => {
    const malformedName = startLayout();
    (malformedName.children[1] as ReturnType<typeof node>).type = "ui:VisualElement";
    assert.ok(check(malformedName).some(message => message.includes("invalid element")));
    assert.ok(validateGregCoreLayout(startLayout(), 0).some(message => message.includes("64 KB")));
    assert.ok(validateGregCoreLayout(startLayout(), 64 * 1024 + 1).some(message => message.includes("64 KB")));
  });

  it("does not pass a layout when reader limits truncate extra elements", () => {
    const layout = startLayout();
    layout.children.push(...Array.from({ length: 371 }, () => node("Label")));
    assert.ok(check(layout).some(message => message.includes("384 element limit")));
  });
});

it("rejects malformed, oversized and deeply nested runtime trees",()=>{
  assert(check(null).length);
  assert(check(node("Label","",[],{text:"x".repeat(16385)})).length);
  const layout=startLayout();
  let child=node("Label");
  for(let i=0;i<30;i++)child=node("VisualElement","",[child]);
  (layout.children[1] as TestNode).children.push(child);
  assert(check(layout).some(issue=>issue.includes("depth")));
});

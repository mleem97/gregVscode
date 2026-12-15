import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

interface StyleApi {
  updateGeometryRule(source: string, selector: string, edits: Map<string, string>): string | null;
  inlineBackgroundValue(style: string): string | undefined;
  parse(source: string, properties: Set<string>): unknown[];
  flattenImports(sheets: Array<{ rules: unknown[]; imports: number[] }>, root: number): { rules: unknown[]; limited: boolean };
  compose(sheets: Array<{ rules: unknown[]; previewBackground: boolean }>): unknown[];
  values(node: unknown, rules: unknown[], inline: Map<string, string>, budget: { work: number; exceeded?: boolean; parents?: WeakMap<MockElement, MockElement>; attachments?: WeakMap<MockElement, unknown[][]> }, inlineAssets?: Map<string, string>): Array<{ property: string; value: string; previewBackground?: boolean; backgroundAsset?: string }>;
}

describe("GregCore USS geometry", () => {
  const styles = loadStyles();

  it("adds a scoped rule and merges consecutive edits without rewriting the existing stylesheet", () => {
    const source = '@import url("tokens.uss");\n.panel { width: 10px; }\n/* Keep this comment */\n';
    const selector = "#main-menu #screen-scroll";
    const added = styles.updateGeometryRule(source, selector, new Map([["left", "12%"], ["top", "25px"]]));
    assert.ok(added?.startsWith(source));
    const resized = styles.updateGeometryRule(added!, selector, new Map([["left", "14%"], ["width", "38px"]]));
    assert.ok(resized?.startsWith(source));
    assert.equal(resized?.match(/#main-menu #screen-scroll/g)?.length, 1);
    assert.match(resized!, /left: 14%;\n    top: 25px;\n    width: 38px;/);
  });

  it("rejects unbalanced USS, selector injection and nonnumeric geometry", () => {
    const edits = new Map([["left", "5px"]]);
    assert.equal(styles.updateGeometryRule(".card {", "#card", edits), null);
    assert.equal(styles.updateGeometryRule(".card { width: 5px; } /* trailing comment", "#card", edits), null);
    assert.equal(styles.updateGeometryRule("", "#card, Button", edits), null);
    assert.equal(styles.updateGeometryRule("", "#card", new Map([["width", "5px; color: red"]])), null);
    assert.equal(styles.updateGeometryRule("", "#card", new Map([["background-image", "5px"]])), null);
  });
});

function loadStyles(): StyleApi {
  const context: { window?: Record<string, unknown> } = { window: {} };
  runInNewContext(readFileSync("media/ui-styles.js", "utf8"), context, {filename: require("node:path").resolve("media/ui-styles.js")});
  return context.window?.GregUiStyles as StyleApi;
}

interface MockElement {
  localName: string;
  parentElement: MockElement | null;
  getAttribute(name: string): string | null;
  hasAttribute(name: string): boolean;
}

function element(localName: string, attributes: Record<string, string> = {}, parentElement: MockElement | null = null): MockElement {
  return {
    localName,
    parentElement,
    getAttribute: (name: string) => attributes[name] ?? null,
    hasAttribute: (name: string) => Object.hasOwn(attributes, name),
  };
}

describe("USS preview selector subset", () => {
  const styles = loadStyles();
  const allowed = new Set(["color", "background-color", "width"]);

  it("scopes template styles to virtual ancestors and respects specificity, nearest scope and inline values", () => {
    const root = element("UXML");
    const instance = element("Instance", {}, root);
    const wrapper = element("VisualElement", {}, instance);
    const imported = element("Label", { class: "card", name: "imported" });
    const outside = element("Label", { class: "card", name: "outside" }, root);
    const properties = new Set([...allowed, "background-image"]);
    const global = styles.parse(".card { color: red; width: 11px; } #imported { width: 30px; }", properties);
    const outer = styles.parse(":root { --surface: #224466; } .card { color: blue; width: 21px; }", properties);
    const local = styles.parse('.card { color: var(--surface); width: 40px; background-image: url("same.png"); }', properties)
      .map(rule => Object.assign(rule as object, { backgroundAssets: new Map([["same.png", "template-image"]]) }));
    const budget = { work: 0, parents: new WeakMap([[imported, wrapper]]), attachments: new WeakMap([
      [instance, [outer]], [wrapper, [local]],
    ]) };
    const values = styles.values(imported, global, new Map(), budget);
    assert.equal(values.find(entry => entry.property === "color")?.value, "#224466");
    assert.equal(values.find(entry => entry.property === "width")?.value, "30px");
    assert.equal(values.find(entry => entry.property === "background-image")?.previewBackground, false);
    assert.equal(values.find(entry => entry.property === "background-image")?.backgroundAsset, "template-image");
    assert.equal(styles.values(outside, global, new Map(), budget).find(entry => entry.property === "color")?.value, "red");
    assert.equal(styles.values(imported, global, new Map([["color", "green"]]), budget).find(entry => entry.property === "color")?.value, "green");
  });

  it("expands imports before local declarations and keeps duplicate branch ordering", () => {
    const root = element("UXML");
    const scope = element("Instance", {}, root);
    const node = element("Label", { class: "card" }, scope);
    const rules = (color: string) => styles.parse(".card { color: " + color + "; }", allowed);
    const entries = [
      { rules: [], imports: [1, 2] },
      { rules: rules("red"), imports: [3] },
      { rules: [], imports: [3] },
      { rules: rules("blue"), imports: [0] },
    ];
    const flattened = styles.flattenImports(entries, 0);
    assert.equal(flattened.limited, false);
    const budget = { work: 0, attachments: new WeakMap([[scope, [flattened.rules]]]) };
    assert.equal(styles.values(node, [], new Map(), budget)[0]?.value, "blue");
    entries[0].rules = rules("green");
    const withLocal = styles.flattenImports(entries, 0);
    const newBudget = { work: 0, attachments: new WeakMap([[scope, [withLocal.rules]]]) };
    assert.equal(styles.values(node, [], new Map(), newBudget)[0]?.value, "green");
  });

  it("keeps an inline background relative to the layout and ahead of USS", () => {
    const node = element("VisualElement", { class: "tile" });
    const rules = styles.parse('.tile { background-image: url("tile.svg"); }', new Set(["background-image"]));
    assert.equal(styles.inlineBackgroundValue('/* background-image: url("ignored.svg") */ color: red; background-image: url("tile.svg");'), 'url("tile.svg")');
    assert.equal(styles.inlineBackgroundValue('background-image: url("tile.svg"); background-image: none;'), "none");
    assert.equal(styles.inlineBackgroundValue('background-image: url("https://example.invalid/tile.svg");'), undefined);
    const inline = new Map([["background-image", 'url("tile.svg")']]);
    const values = styles.values(node, rules, inline, { work: 0 }, new Map([["tile.svg", "layout-paint"]]));
    assert.equal(values[0].backgroundAsset, "layout-paint");
    assert.equal(values[0].previewBackground, false);
    const unpainted = styles.values(node, rules, inline, { work: 0 });
    assert.equal(unpainted[0].previewBackground, false);
    assert.equal(unpainted[0].backgroundAsset, undefined);
    const fallback = styles.values(node, rules, inline, { work: 0, exceeded: true }, new Map([["tile.svg", "layout-paint"]]));
    assert.equal(fallback[0].backgroundAsset, "layout-paint");
  });

  it("retains local background references as inert values for explicit preview loading", () => {
    const box = element("VisualElement", { class: "icon" });
    const properties = new Set(["background-image"]);
    const rules = styles.parse([
      '.icon { background-image: url("../Icons/network.svg"); }',
      '.icon { background-image: url("https://example.invalid/icon.svg"); }',
    ].join("\n"), properties);
    const result = styles.values(box, rules, new Map(), { work: 0 });
    assert.equal(result[0].value, 'url("../Icons/network.svg")');
  });

  it("cascades across linked sheets while retaining specificity and background origin", () => {
    const root = element("UXML");
    const normal = element("VisualElement", { class: "card" }, root);
    const selected = element("VisualElement", { class: "card", name: "selected" }, root);
    const properties = new Set([...allowed, "background-image"]);
    const first = styles.parse(`
      :root { --ink: #234567; }
      .card { color: red; background-image: url("first.svg"); }
      #selected { color: blue; }
    `, properties);
    const second = styles.parse(`.card { color: var(--ink); background-image: url("second.svg"); }`, properties);
    const rules = styles.compose([{ rules: first, previewBackground: true }, { rules: second, previewBackground: false }]);
    const normalValues = styles.values(normal, rules, new Map(), { work: 0 });
    assert.equal(normalValues.find(entry => entry.property === "color")?.value, "#234567");
    const image = normalValues.find(entry => entry.property === "background-image");
    assert.equal(image?.value, 'url("second.svg")');
    assert.equal(image?.previewBackground, false);
    const selectedValues = styles.values(selected, rules, new Map(), { work: 0 });
    assert.equal(selectedValues.find(entry => entry.property === "color")?.value, "blue");
    const single = styles.values(normal, first, new Map(), { work: 0 });
    assert.equal(single.find(entry => entry.property === "background-image")?.previewBackground, undefined);
  });

  it("inherits root tokens and applies local theme overrides without leaking to siblings", () => {
    const root = element("UXML");
    const dark = element("VisualElement", { class: "dark" }, root);
    const darkButton = element("Button", {}, dark);
    const lightButton = element("Button", {}, root);
    const rules = styles.parse([
      ":root { --Ink: #26364a; --base: #fff; --surface: var(--base); }",
      ".dark { --base: #000; --Ink: #e4ebf3; --surface: var(--legacy-surface); }",
      ":root { --legacy-surface: var(--surface); }",
      "Button { color: var(--Ink); background-color: var(--surface); }",
    ].join("\n"), allowed);
    const budget = { work: 0 };
    const darkValues = styles.values(darkButton, rules, new Map(), budget);
    assert.equal(darkValues[0].value, "#e4ebf3");
    assert.equal(darkValues[1].value, "#fff");
    const lightValues = styles.values(lightButton, rules, new Map(), budget);
    assert.equal(lightValues[0].value, "#26364a");
    assert.ok(lightValues.every(entry => !entry.property.startsWith("--")));
  });

  it("resolves inline references and bounded fallbacks without forwarding unresolved CSS", () => {
    const root = element("UXML");
    const button = element("Button", {}, root);
    const rules = styles.parse([
      ":root { --a: var(--b); --b: var(--a); --url: url(https://example.invalid); --width: 80%; }",
      "Button { color: var(--a, rgb(255, 0, 0)); background-color: var(--url); }",
    ].join("\n"), allowed);
    const values = styles.values(button, rules, new Map([["width", "var(--width)"]]), { work: 0 });
    assert.deepEqual(JSON.parse(JSON.stringify(values)), [
      { property: "color", value: "rgb(255, 0, 0)" },
      { property: "width", value: "80%" },
    ]);
    const inline = new Map([["width", "var(--vscode-example)"]]);
    assert.equal(styles.values(button, rules, inline, { work: 0, exceeded: true }).length, 0);
  });

  it("matches type, id, class, attribute, descendant and child selectors", () => {
    const root = element("VisualElement", { class: "shell active" });
    const panel = element("VisualElement", { name: "settings", class: "panel", enabled: "true" }, root);
    const label = element("Label", { class: "title" }, panel);
    const rules = styles.parse([
      "VisualElement { color: gray; }",
      ".shell.active > .panel[enabled=\"true\"] Label.title { color: navy; width: 80%; }",
      "#settings > Label { background-color: white; }",
      "#settings Label { color: teal; }",
    ].join("\n"), allowed);
    assert.deepEqual(JSON.parse(JSON.stringify(styles.values(label, rules, new Map(), { work: 0 }))), [
      { property: "color", value: "teal" },
      { property: "width", value: "80%" },
      { property: "background-color", value: "white" },
    ]);
  });

  it("backtracks through descendant candidates before checking an earlier child step", () => {
    const root = element("VisualElement", { class: "shell" });
    const outer = element("VisualElement", { class: "panel" }, root);
    const middle = element("VisualElement", {}, outer);
    const inner = element("VisualElement", { class: "panel" }, middle);
    const label = element("Label", {}, inner);
    const rules = styles.parse(".shell > .panel Label { color: navy; }", allowed);
    assert.equal(styles.values(label, rules, new Map(), { work: 0 })[0].value, "navy");
  });

  it("uses selector specificity, later source order, and inline values", () => {
    const root = element("VisualElement", { class: "shell" });
    const child = element("Button", { name: "save", class: "action" }, root);
    const rules = styles.parse("Button { color: red; } .action { color: blue; } #save { color: green; } #save { color: purple; }", allowed);
    assert.equal(styles.values(child, rules, new Map([["color", "black"]]), { work: 0 })[0].value, "black");
    assert.equal(styles.values(child, rules, new Map(), { work: 0 })[0].value, "purple");
  });

  it("keeps unsupported selectors and fetch-capable CSS values out of the preview", () => {
    const node = element("Button", { name: "save", class: "action" });
    const rules = styles.parse("Button:hover { color: red; } Button { background-color: url(https://example.invalid/x); } Button { color: blue; }", allowed);
    assert.deepEqual(JSON.parse(JSON.stringify(styles.values(node, rules, new Map(), { work: 0 }))), [{ property: "color", value: "blue" }]);
  });

  it("skips whole unsupported nested at-rule blocks", () => {
    const node = element("Button");
    const rules = styles.parse("@media (min-width: 1px) { Button { color: red; } Button { color: orange; } } Button { color: blue; }", allowed);
    assert.deepEqual(JSON.parse(JSON.stringify(styles.values(node, rules, new Map(), { work: 0 }))), [{ property: "color", value: "blue" }]);
  });

  it("continues parsing valid rules after an unsupported statement at-rule", () => {
    const node = element("Button");
    const rules = styles.parse("@import url(theme.uss); Button { color: blue; }", allowed);
    assert.deepEqual(JSON.parse(JSON.stringify(styles.values(node, rules, new Map(), { work: 0 }))), [{ property: "color", value: "blue" }]);
  });

  it("bounds selector work on large stylesheets", () => {
    const node = element("Label", { class: "x" });
    const rules = styles.parse(Array.from({ length: 2_001 }, () => ".x { color: red; }").join("\n"), allowed);
    assert.equal(rules.length, 2_000);
    const budget: { work: number; exceeded?: boolean } = { work: 999_999 };
    styles.values(node, rules, new Map(), budget);
    assert.equal(budget.exceeded, true);
  });

  it("rejects selectors with excessive predicates and charges predicate work", () => {
    const selectors = Array.from({ length: 65 }, (_, index) => `.c${index}`).join("");
    assert.equal(styles.parse(`${selectors} { color: red; }`, allowed).length, 0);
    assert.equal(styles.parse(`${Array.from({ length: 65 }, () => ".x").join(" ")} { color: red; }`, allowed).length, 0);
    const node = element("Label", { class: Array.from({ length: 64 }, (_, index) => `c${index}`).join(" ") });
    const rules = styles.parse(`${Array.from({ length: 64 }, (_, index) => `.c${index}`).join("")} { color: red; }`, allowed);
    const budget: { work: number; exceeded?: boolean } = { work: 999_990 };
    styles.values(node, rules, new Map(), budget);
    assert.equal(budget.exceeded, true);
  });

  it("falls back atomically to inline values when the shared work budget expires", () => {
    const node = element("Label", { class: "hot" });
    const rules = styles.parse(".hot { color: red; width: 80%; }", allowed);
    const budget: { work: number; exceeded?: boolean } = { work: 999_999 };
    assert.deepEqual(JSON.parse(JSON.stringify(styles.values(node, rules, new Map([["color", "black"]]), budget))), [{ property: "color", value: "black" }]);
    assert.equal(budget.exceeded, true);
  });
});

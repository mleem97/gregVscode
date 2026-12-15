import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { generatePortablePrefab, generateUiCode, isPortableLayoutText, normalizeUiTree } from "../src/uiExport.js";

it("moves and resizes Unity Toolkit offsets without losing anchors or percentage units", () => {
  const context = {};
  runInNewContext(readFileSync("media/ui-preview.js", "utf8"), context);
  const api = (context as { GregUiPreview: { toolkitGeometryDelta(axes: unknown[], x: number, y: number, resize: boolean): Map<string, string> } }).GregUiPreview;
  const horizontal = { startName: "left", endName: "right", sizeName: "width", start: "10%", end: "20px", dimension: "", parent: 400, offset: 40, size: 340, minimum: 0, maximum: 400 };
  const vertical = { startName: "top", endName: "bottom", sizeName: "height", start: "", end: "10%", dimension: "40px", parent: 200, offset: 140, size: 40, minimum: 30, maximum: 200 };
  const axes = [horizontal, vertical];
  assert.deepEqual(Array.from(api.toolkitGeometryDelta(axes, 20, -10, false), ([property, value]) => [property, value]),
    [["left", "15%"], ["right", "0px"], ["bottom", "15%"]]);
  assert.deepEqual(Array.from(api.toolkitGeometryDelta(axes, 20, -20, true), ([property, value]) => [property, value]),
    [["right", "0px"], ["bottom", "15%"], ["height", "30px"]]);
  assert.equal(api.toolkitGeometryDelta(axes, Number.NaN, 0, true).size, 0);
});

it("exports cached GUIStyle overrides for fixed and automatic IMGUI controls", () => {
  const style = { guiFontSize: "19", guiFontStyle: "BoldAndItalic", guiAlignment: "UpperRight",
    guiTextColor: "#10ff3480", guiRichText: "true", guiWordWrap: "false" };
  const flow = generateUiCode("imgui", normalizeUiTree({ type: "UXML", children: [
    { type: "Label", text: "<b>Operations</b>", attributes: style, children: [] },
    { type: "PasswordField", attributes: style, children: [] },
    { type: "Label", text: "Default", attributes: { guiFontSize: "9999", guiTextColor: "url(invalid)" }, children: [] },
    { type: "Toolbar", attributes: style, children: [] },
  ] }), "StyleFlow");
  assert.match(flow, /private GUIStyle _gregStyle1;/);
  assert.match(flow, /var gregStyleBase1 = GUI\.skin\.label;/);
  assert.match(flow, /!object\.ReferenceEquals\(_gregStyle1Base, gregStyleBase1\)/);
  assert.match(flow, /_gregStyle1 = new GUIStyle\(gregStyleBase1\);/);
  assert.match(flow, /_gregStyle1\.fontSize = 19;/);
  assert.match(flow, /_gregStyle1\.fontStyle = FontStyle\.BoldAndItalic;/);
  assert.match(flow, /_gregStyle1\.alignment = TextAnchor\.UpperRight;/);
  assert.match(flow, /_gregStyle1\.onFocused\.textColor = new Color32\(16, 255, 52, 128\);/);
  assert.match(flow, /_gregStyle1\.richText = true;/);
  assert.match(flow, /_gregStyle1\.wordWrap = false;/);
  assert.match(flow, /GUILayout\.Label\("<b>Operations<\/b>", _gregStyle1\);/);
  assert.match(flow, /GUILayout\.PasswordField\(_PasswordField_2_2, '\*', _gregStyle2\);/);
  assert.doesNotMatch(flow, /_gregStyle2\.(richText|wordWrap) =/);
  assert.match(flow, /GUILayout\.Label\("Default"\);/);
  assert.doesNotMatch(flow, /var gregStyleBase3|GUI\.skin\.[a-z]+\s*=/);
  assert.match(flow, /_gregStyle4\.name = "GregUI_StyledToolbar_4";/);

  const fixed = generateUiCode("imgui", normalizeUiTree({ type: "UXML", children: [
    { type: "GUIArea", children: [{ type: "GUIWindow", text: "Options", attributes: style, children: [
      { type: "GUITextArea", attributes: style, children: [] },
      { type: "GUISelectionGrid", attributes: { ...style, columns: "2" }, children: [] },
    ] }] },
  ] }), "StyleFixed");
  assert.match(fixed, /var gregStyleBase2 = GUI\.skin\.window;/);
  assert.match(fixed, /^ +}, "Options", _gregStyle2\);$/m);
  assert.match(fixed, /var gregStyleBase3 = GUI\.skin\.textArea;/);
  assert.match(fixed, /GUI\.TextArea\(new Rect\(.+\), _GUITextArea_3_3, _gregStyle3\);/);
  assert.match(fixed, /GUI\.SelectionGrid\(.+, 2, _gregStyle4\);/);
});

it("exports legacy uGUI input modes, no-notify initialization and placeholder wiring", () => {
  const tree = normalizeUiTree({ type: "UXML", children: [
    { type: "InputField", value: "12345", attributes: { contentType: "Pin", lineType: "MultiLineNewline", characterLimit: "4", "placeholder-text": 'Enter "PIN"', readOnly: "true" }, children: [] },
    { type: "TextField", value: "a\nb", attributes: { multiline: "true", "max-length": "30", "is-read-only": "true", interactable: "false" }, children: [] },
    { type: "InputField", attributes: { contentType: "Invalid", lineType: "Invalid", characterLimit: "99999" }, children: [] },
    { type: "TextField", attributes: { password: " True " }, children: [] },
  ] });
  const code = generateUiCode("ugui", tree, "Input");
  assert.match(code, /element1Input\.lineType = InputField\.LineType\.SingleLine;/);
  assert.match(code, /element1Input\.contentType = InputField\.ContentType\.Pin;/);
  assert.match(code, /element1Input\.characterLimit = Mathf\.RoundToInt\(4f\);/);
  assert.match(code, /element1Input\.placeholder = element1Hint;/);
  assert.match(code, /element1Hint\.text = "Enter \\"PIN\\"";/);
  assert.match(code, /element1Hint\.supportRichText = false;/);
  assert.match(code, /element1Input\.SetTextWithoutNotify\("12345"\);/);
  assert.match(code, /element2Input\.lineType = InputField\.LineType\.MultiLineNewline;/);
  assert.match(code, /element2Input\.characterLimit = Mathf\.RoundToInt\(30f\);/);
  assert.match(code, /element2Input\.readOnly = true;/);
  assert.match(code, /element2Input\.interactable = false;/);
  assert.match(code, /element3Input\.contentType = InputField\.ContentType\.Standard;/);
  assert.match(code, /element3Input\.characterLimit = Mathf\.RoundToInt\(0f\);/);
  assert.match(code, /element4Input\.contentType = InputField\.ContentType\.Password;/);
});

it("exports TMP graphics and inputs with Resource fonts, masked viewport and safe enums", () => {
  const root = normalizeUiTree({ type: "UXML", children: [
    { type: "TextMeshProUGUI", name: "Heading", text: "Welcome", style: "color: #abc; font-size: 24px",
      attributes: { fontResource: 'Fonts/School "Medium"', alignment: "TopRight", textWrappingMode: "PreserveWhitespace", richText: "false" }, children: [] },
    { type: "TMP_InputField", name: "PIN", value: "1234", style: "font-size: 18px",
      attributes: { fontResource: "Fonts/Terminal", "placeholder-text": "Enter PIN", contentType: "Pin", lineType: "MultiLineNewline",
        characterLimit: "4", readOnly: "true" }, children: [] },
    { type: "TextMeshProUGUI", name: "Empty", attributes: { alignment: "invalid" }, children: [] },
  ] });
  const code = generateUiCode("ugui", root, "TMP");
  assert.match(code, /element1\.gameObject\.AddComponent<global::TMPro\.TextMeshProUGUI>/);
  assert.match(code, /Resources\.Load<global::TMPro\.TMP_FontAsset>\("Fonts\/School \\"Medium\\""/);
  assert.match(code, /element1Text\.alignment = global::TMPro\.TextAlignmentOptions\.TopRight;/);
  assert.match(code, /element1Text\.textWrappingMode = global::TMPro\.TextWrappingModes\.PreserveWhitespace;/);
  assert.match(code, /element1Text\.fontSize = 24;/);
  assert.match(code, /element1Text\.richText = false;/);
  assert.match(code, /element2TextViewport\.gameObject\.AddComponent<RectMask2D>/);
  assert.match(code, /element2Input\.textViewport = element2TextViewport;/);
  assert.match(code, /element2Input\.contentType = global::TMPro\.TMP_InputField\.ContentType\.Pin;/);
  assert.match(code, /element2Input\.lineType = global::TMPro\.TMP_InputField\.LineType\.SingleLine;/);
  assert.match(code, /element2Input\.richText = false;/);
  assert.match(code, /element2Input\.SetTextWithoutNotify\("1234"\);/);
  assert.match(code, /element2Hint\.text = "Enter PIN";/);
  assert.match(code, /element2Hint\.font = element2Value\.font;/);
  assert.match(code, /element3Text\.text = "";/);
  assert.match(code, /element3Text\.alignment = global::TMPro\.TextAlignmentOptions\.Left;/);
  const conflict = normalizeUiTree({ type: "UXML", children: [{ type: "TextMeshProUGUI", components: [{ type: "Image" }], children: [] }] });
  assert.throws(() => generateUiCode("ugui", conflict, "Conflict"), /more than one Graphic/);
  for (const type of ["InputField", "UnityEngine.UI.Selectable", "TMPro.TMP_Dropdown"]) {
    const duplicateInput = normalizeUiTree({ type: "UXML", children: [{ type: "TMP_InputField", components: [{ type }], children: [] }] });
    assert.throws(() => generateUiCode("ugui", duplicateInput, "Conflict"), /more than one Selectable/);
  }
});

it("exports ScrollView axis layout, viewport, bars and ScrollRect settings", () => {
  const root = normalizeUiTree({ type: "UXML", children: [
    { type: "ScrollView", attributes: { mode: "Horizontal", scrollbarVisibility: "Permanent", inertia: "false", movementType: "Clamped" },
      components: [{ type: "ScrollRect", attributes: { scrollSensitivity: "4", vertical: "true" } }], children: [] },
    { type: "ScrollView", attributes: { mode: "VerticalAndHorizontal", scrollbarVisibility: "AutoHideAndExpandViewport" }, children: [] },
    { type: "ScrollView", children: [] },
  ] });
  const code = generateUiCode("ugui", root, "ScrollFixture");
  assert.match(code, /element1Content\.gameObject\.AddComponent<HorizontalLayoutGroup>\(\)/);
  assert.match(code, /element1ContentSize\.horizontalFit = ContentSizeFitter\.FitMode\.PreferredSize/);
  assert.doesNotMatch(code, /element1ContentSize\.verticalFit/);
  assert.match(code, /element1Viewport\.offsetMin = new Vector2\(0f, 16f\)/);
  assert.match(code, /element1Scroll\.horizontalScrollbar = element1HorizontalBar/);
  assert.match(code, /element1Scroll\.vertical = false/);
  assert.match(code, /element1Scroll\.movementType = ScrollRect\.MovementType\.Clamped/);
  assert.match(code, /element1Scroll\.scrollSensitivity = 4f/);
  assert.match(code, /element2Scroll\.verticalScrollbarVisibility = ScrollRect\.ScrollbarVisibility\.AutoHideAndExpandViewport/);
  assert.match(code, /element2Scroll\.horizontalScrollbar = element2HorizontalBar/);
  assert.match(code, /element3Scroll\.vertical = true/);
  assert.doesNotMatch(code, /element3Scroll\.(vertical|horizontal)Scrollbar/);
});

it("exports wired uGUI dropdown and scrollbar components with their authored settings", () => {
  const root = normalizeUiTree({ type: "UXML", children: [
    { type: "Dropdown", value: 'Safe "quoted" mode', style: "width: 220px; height: 36px", attributes: { choices: 'Normal, ,Safe "quoted" mode', interactable: "false" }, children: [] },
    { type: "Scrollbar", value: "0.75", attributes: { direction: "TopToBottom", size: "0.3", numberOfSteps: "5" }, children: [] },
    { type: "Scrollbar", value: "2", attributes: { direction: "Invalid", size: "2", numberOfSteps: "-1" },
      components: [{ type: "Image", attributes: { spriteResource: "Tracks/Steel" } }], children: [] },
  ] });
  const code = generateUiCode("ugui", root, "Controls");
  assert.match(code, /DefaultControls\.CreateDropdown\(new DefaultControls\.Resources\(\)\)/);
  assert.match(code, /element1Dropdown\.AddOptions\(new System\.Collections\.Generic\.List<string>/);
  assert.match(code, /element1Dropdown\.SetValueWithoutNotify\(1\)/);
  assert.match(code, /element1Dropdown\.interactable = false/);
  assert.match(code, /element1\.sizeDelta = new Vector2\(220f, 36f\)/);
  assert.match(code, /Safe \\"quoted\\" mode/);
  assert.match(code, /DefaultControls\.CreateScrollbar\(new DefaultControls\.Resources\(\)\)/);
  assert.match(code, /element2Scrollbar\.SetDirection\(Scrollbar\.Direction\.TopToBottom, false\)/);
  assert.match(code, /element2Scrollbar\.size = 0\.3f/);
  assert.match(code, /element2Scrollbar\.numberOfSteps = Mathf\.RoundToInt\(5f\)/);
  assert.match(code, /element2Scrollbar\.SetValueWithoutNotify\(0\.75f\)/);
  assert.match(code, /element2Layout\.preferredHeight = 160f/);
  assert.match(code, /element2\.sizeDelta = new Vector2\(20f, 160f\)/);
  assert.match(code, /element3Scrollbar\.SetDirection\(Scrollbar\.Direction\.LeftToRight, false\)/);
  assert.match(code, /element3Scrollbar\.size = 0\.2f/);
  assert.match(code, /element3Scrollbar\.SetValueWithoutNotify\(0\.5f\)/);
  assert.match(code, /element3FactoryImage = element3Control\.GetComponent<Image>\(\)/);
  assert.match(code, /Resources\.Load<Sprite>\("Tracks\/Steel"\)/);
  assert.doesNotMatch(code, /Assign its Template|AddComponent<(Dropdown|Scrollbar)>/);
});

it("maps supported inline uGUI paint into bounded C# color and font assignments", () => {
  const root = normalizeUiTree({ type: "UXML", children: [
    { type: "Text", style: 'color: #fff; color: #1a2b3c80; font-size: 18px; content: "ignored; color: #f00";', children: [] },
    { type: "Button", style: "background-color: rgba(16, 32, 48, .5); color: #abcd; font-size: 14.5px", children: [] },
    { type: "Toggle", style: "background-color: transparent; color: rgb(1, 2, 3)", children: [] },
    { type: "InputField", style: "background-color: rgb(256, 0, 0); color: var(--ink); font-size: 513px", children: [] },
    { type: "Slider", style: "background-color: /* track */ #123;", children: [] },
  ] });
  const code = generateUiCode("ugui", root, "Paint");
  assert.match(code, /element1Text\.color = new Color32\(26, 43, 60, 128\);/);
  assert.match(code, /element1Text\.fontSize = 18;/);
  assert.match(code, /element2Image\.color = new Color32\(16, 32, 48, 128\);/);
  assert.match(code, /element2Label\.color = new Color32\(170, 187, 204, 221\);/);
  assert.match(code, /element2Label\.fontSize = 15;/);
  assert.match(code, /element3Image\.color = Color\.clear;/);
  assert.match(code, /element3Label\.color = new Color32\(1, 2, 3, 255\);/);
  assert.match(code, /element4Image\.color = new Color\(0\.08f, 0\.11f, 0\.15f, 1f\);/);
  assert.doesNotMatch(code, /element4Value\.fontSize =/);
  assert.match(code, /element5Track\.color = new Color32\(17, 34, 51, 255\);/);
});

describe("portable layout presets", () => {
  it("exports each preset through its advertised Unity UI system", () => {
    type Recipe = [string, Record<string, string>, Recipe[]?];
    const source = readFileSync("media/ui-builder.js", "utf8");
    const catalog = source.match(/const layoutRecipes = (\{[\s\S]*?\n  \});/);
    assert.ok(catalog);
    const recipes = runInNewContext(`(${catalog[1]})`) as Record<"ugui" | "imgui", [string, Recipe][]>;
    function toNode([type, { text, value, ...attributes }, children = []]: Recipe): unknown {
      return { type, text, value, attributes, children: children.map(toNode) };
    }
    for (const system of ["ugui", "imgui"] as const) {
      assert.equal(recipes[system].length, 2);
      for (const [title, recipe] of recipes[system]) {
        const node = toNode(recipe);
        const children = system === "ugui" ? [{ type: "Canvas", children: [node] }]
          : recipe[0] === "GUIWindow" ? [{ type: "GUIArea", children: [node] }] : [node];
        assert.ok(isPortableLayoutText(JSON.stringify({ format: "gregui-layout-v1", system, nodes: children })), title);
        const code = generateUiCode(system, normalizeUiTree({ type: "UXML", children }), "Preset");
        assert.doesNotMatch(code, /Unsupported|Unmapped attributes/i, title);
        assert.match(code, title === "Form row" ? /AddComponent<InputField>/ : /"Confirm"/, title);
        if (recipe[0] === "GUIWindow") assert.match(code, /GUI\.Window\(/);
        if (system === "ugui") assert.match(code, /AddComponent<Canvas>/);
      }
    }
  });
});

describe("portable GregUI layout format", () => {
  const valid = JSON.stringify({ format: "gregui-layout-v1", system: "ugui", nodes: [{ type: "Panel", children: [] }] });
  it("accepts bounded v1 trees and rejects unknown or malformed fields", () => {
    assert.equal(isPortableLayoutText(valid), true);
    assert.equal(isPortableLayoutText(valid.replace('"ugui"', '"other"')), false);
    assert.equal(isPortableLayoutText(valid.replace('"Panel"', '"toString"')), true);
    assert.equal(isPortableLayoutText(valid.replace('"nodes"', '"future", "nodes"')), false);
    assert.equal(isPortableLayoutText(valid.replace('"children":[]', '"children":[],"future":1')), false);
    assert.equal(isPortableLayoutText(`{"format":"gregui-layout-v1","system":"ugui","nodes":[{"type":"Panel","attributes":{"name":"x"},"children":[]}]}`), false);
    assert.equal(isPortableLayoutText("not json"), false);
  });

  it("accepts validated uGUI component stacks while rejecting unsafe shapes", () => {
    const componentLayout = JSON.stringify({ format: "gregui-layout-v1", system: "ugui", nodes: [{
      type: "Panel", components: [{ type: "UnityEngine.UI.Outline", attributes: { effectDistanceX: "2" } }], children: [],
    }] });
    assert.equal(isPortableLayoutText(componentLayout), true);
    assert.equal(isPortableLayoutText(componentLayout.replace('"ugui"', '"imgui"')), false);
    assert.equal(isPortableLayoutText(componentLayout.replace("UnityEngine.UI.Outline", "UnityEngine.UI.Outline); evil (")), false);
    assert.equal(isPortableLayoutText(componentLayout.replace('"effectDistanceX":"2"', '"effectDistanceX":2')), false);
    const reservedAttribute = JSON.stringify({ format: "gregui-layout-v1", system: "ugui", nodes: [{ type: "Panel", attributes: { "data-gregui-components": "[]" }, children: [] }] });
    assert.equal(isPortableLayoutText(reservedAttribute), false);
  });
});

describe("Unity 6.4 runtime palette", () => {
  it("contains 50 unique runtime elements plus five UXML authoring helpers", () => {
    const source = readFileSync("media/ui-builder.js", "utf8");
    const declaration = source.split("const toolkitPaletteCatalog = ")[1]?.split("\n  ];")[0] ?? "";
    const elements = [...declaration.matchAll(/\['([A-Za-z][A-Za-z0-9]*)', '[^']*'\]/g)].map(match => match[1]);
    const helpers = new Set(["Template", "Instance", "AttributeOverrides", "Columns", "Column"]);
    assert.equal(elements.filter(element => !helpers.has(element)).length, 50);
    assert.equal(new Set(elements).size, elements.length);
    assert.ok(elements.includes("MultiColumnTreeView"));
    assert.ok(elements.includes("UnsignedLongField"));
    assert.ok(!elements.includes("ColorField"));
    for (const helper of helpers) assert.ok(elements.includes(helper));
    assert.match(source, /node\.setAttribute\('src', 'ReusableTemplate\.uxml'\)/);
    assert.match(source, /if \(\['Slider', 'HorizontalSlider', 'VerticalSlider', 'Scrollbar'\]\.includes\(type\)\) \{ node\.setAttribute\('minValue', '0'\); node\.setAttribute\('maxValue', '1'\); node\.setAttribute\('value', '0\.5'\); \}/);
    assert.match(source, /if \(\['HorizontalScrollbar', 'VerticalScrollbar'\]\.includes\(type\)\) \{ node\.setAttribute\('minValue', '0'\); node\.setAttribute\('maxValue', '100'\); node\.setAttribute\('value', '0'\); node\.setAttribute\('size', '1'\); \}/);
    assert.match(source, /drawTree\(tree, documentXml\.documentElement, \[\]\)/);
    assert.match(source, /root\.insertBefore\(node, firstVisual \|\| null\)/);
    assert.match(source, /function validToolkitPlacement\(parent, childName, childNamespace\)/);
    assert.match(source, /function uniqueElementValue\(parent, elementName, attribute, baseValue\)/);
    assert.match(source, /child\.localName === 'Template' && child\.getAttribute\('name'\)\?\.trim\(\)/);
    assert.match(source, /childName === 'AttributeOverrides'.*parent\?\.namespaceURI === toolkitNamespace && parent\.localName === 'Instance'/);
    assert.match(source, /node\.setAttribute\('element-name', 'target-element'\)/);
    assert.match(source, /node\?\.namespaceURI === 'UnityEngine\.UIElements' && \['Template', 'Columns', 'Column', 'AttributeOverrides'\]\.includes\(node\.localName\)/);
    assert.match(source, /if \(name === 'element-name' && !value\.trim\(\)\)/);
    assert.match(source, /Unity does not allow class, name or style overrides/);
    assert.match(source, /element-name is required for an attribute override/);
    assert.match(source, /Add AttributeOverrides from the palette so element-name is initialized/);
    assert.match(source, /explicitEmptyOverride = selected\.namespaceURI === 'UnityEngine\.UIElements'/);
    assert.match(source, /candidateNamespace === undefined \|\| candidateNamespace === null/);
    assert.match(source, /canAcceptBlock\(insertionParent, tag, isToolkit \|\| templateDeclaration\)/);
    assert.match(source, /function canAcceptBlock\(parent, tag, isToolkit = false\)/);
    assert.match(source, /parent\.localName === 'Columns'\) return candidateNamespace === 'UnityEngine\.UIElements' && type === 'Column'/);
    assert.match(source, /parent\.localName === 'AttributeOverrides'\) return false/);
    assert.match(source, /else \{ clearDropTargets\(\); event\.stopPropagation\(\); \}/);
    assert.match(source, /templateDeclaration && !isToolkit \? toolkitElementName\(type, documentXml\.documentElement\)/);
    assert.match(source, /button\.ondragstart = event =>/);
    assert.match(source, /row\.ondrop = event =>/);
    assert.match(source, /box\.ondrop = event =>/);
    assert.match(source, /draggingPaletteTag = tag/);
    assert.match(source, /draggingPaletteTag = ''/);
    assert.match(source, /validToolkitPlacement\(selected\.parentNode, newType, qualified\.namespace\)/);
    assert.match(source, /validToolkitPlacement\(targetParent, moving\.localName, moving\.namespaceURI\)/);
    assert.match(source, /function validImguiPlacement\(parent, type, ignored = null\)/);
    assert.match(source, /validImguiPlacement\(selected\.parentNode, newType, selected\)/);
    assert.match(source, /validImguiPlacement\(targetParent, moving\.localName, moving\)/);
    assert.match(source, /imguiFixedTypes\.has\(type\) && type !== 'GUIArea'/);
    assert.match(source, /!nonVisualUxmlObjects && !fixedImguiInspector/);
    assert.match(source, /const manipulateFixed = \(event, resizing\) =>/);
    assert.match(source, /window\.addEventListener\('pointermove', onMove\); window\.addEventListener\('pointerup', finish\)/);
    assert.match(source, /pendingRectGripFocusId = previewId; changed\(\)/);
    assert.match(source, /const raw = area\?\.getAttribute\(name\)/);
    assert.match(source, /value >= 1 && value <= 100_000 \? value : fallback/);
  });

  it("uses typed Inspector controls for common UI Toolkit properties", () => {
    const source = readFileSync("media/ui-builder.js", "utf8");
    const extension = readFileSync("src/extension.ts", "utf8");
    assert.match(source, /window\.GregUiFields\.create\(document, \(\) => locked\)/);
    assert.match(source, /window\.GregUiPreview/);
    assert.match(extension, /const fieldsScript = panel\.webview\.asWebviewUri/);
    assert.match(extension, /const previewScript = panel\.webview\.asWebviewUri/);
    assert.match(extension, /src="\$\{fieldsScript\}"><\/script><script nonce="\$\{nonce\}" src="\$\{previewScript\}"><\/script><script nonce="\$\{nonce\}" src="\$\{stylesScript\}"><\/script><script nonce="\$\{nonce\}" src="\$\{script\}"/);
    assert.match(source, /bind\('Password', 'password', 'checkbox'/);
    assert.match(source, /bind\('Value', 'value', isTrueAttribute\(selected, 'password'\) \? 'password' : 'text'\)/);
    assert.match(source, /querySelectorAll\('button,input,textarea,select'\)/);
    assert.match(source, /selected\.hasAttribute\(attribute\) \? selected\.getAttribute\(attribute\) : ''/);
    assert.match(source, /!attr\.namespaceURI && handledAttributes\.has\(attr\.localName\)/);
    assert.match(source, /bind\('Minimum', 'low-value', 'number', '0'\)/);
    assert.match(source, /choose\('Scale mode', 'scale-mode'/);
    assert.match(source, /choose\('Virtualization', 'virtualization-method'/);
    assert.doesNotMatch(source, /window\.prompt/);
    assert.match(source, /attributeName\.setAttribute\('aria-label', 'New UXML attribute name'\)/);
    assert.match(source, /customType\.setAttribute\('aria-label', 'Custom Unity component type'\)/);
    assert.match(source, /addBlock\(isPortableLayout\(\) \? 'Panel' : 'VisualElement', !isPortableLayout\(\)\)/);
    assert.match(source, /function validComponentTypeName\(value\)/);
    assert.match(source, /portableStandardAttributes = new Set\(\['name', 'text', 'value', 'class', 'style'\]\)/);
    assert.match(source, /selected\.attributes\.length >= 128/);
    assert.match(readFileSync("media/ui-builder.css", "utf8"), /\.component-property-add\[hidden\] \{ display:none; \}/);
    assert.match(source, /name === 'xmlns'/);
    assert.match(source, /!event\.isComposing && !event\.repeat/);
    assert.match(source, /add\.onclick = \(\) => \{ attributeAdd\.hidden = !attributeAdd\.hidden/);
  });

  it("keeps checkbox semantics for UXML, portable controls and choice values", () => {
    const source = readFileSync("media/ui-fields.js", "utf8");
    const moduleShim: { exports: unknown } = { exports: {} };
    runInNewContext(source, { module: moduleShim });
    const browserGlobal: Record<string, unknown> = {};
    runInNewContext(source, { globalThis: browserGlobal, window: browserGlobal });
    assert.equal(typeof (browserGlobal.GregUiFields as { create?: unknown })?.create, "function");
    const api = moduleShim.exports as {
      create(document: unknown, isLocked: () => boolean): {
        field(name: string, value: string | null, onChange: (value: string) => void, kind?: string): any;
        choiceField(name: string, value: string, onChange: (value: string) => void, choices: string[]): any;
        isTrueAttribute(node: { getAttribute(name: string): string | null }, name: string): boolean;
      };
    };
    const document = {
      createElement(tagName: string) {
        return {
          tagName, children: [] as any[], value: "", textContent: "", disabled: false,
          append(...children: any[]) { this.children.push(...children); },
        };
      },
    };
    const controls = api.create(document, () => false);
    const changed: string[] = [];
    const unset = controls.field("Expanded", null, value => changed.push(value), "checkbox").children[1];
    assert.equal(unset.indeterminate, true);
    unset.checked = true;
    unset.onchange();
    assert.deepEqual(changed, ["true"]);
    assert.equal(unset.indeterminate, false);

    assert.equal(controls.field("Password", " True ", () => {}, "checkbox").children[1].checked, true);
    assert.equal(controls.field("Toggle", "TrUe", () => {}, "portable-checkbox").children[1].checked, true);
    assert.equal(controls.field("Toggle", " True ", () => {}, "portable-checkbox").children[1].checked, false);
    assert.equal(controls.field("Interactable", "False", () => {}, "portable-exact-checkbox").children[1].checked, true);
    assert.equal(controls.field("Interactable", "false", () => {}, "portable-exact-checkbox").children[1].checked, false);
    assert.equal(controls.isTrueAttribute({ getAttribute: () => " True " }, "password"), true);

    let selectedChoice = "";
    const custom = controls.choiceField("Mode", "VendorMode", value => selectedChoice = value, ["Default", "Custom"]);
    assert.equal(custom.children[1].children[0].value, "VendorMode");
    custom.children[1].value = "Custom";
    custom.children[1].onchange();
    assert.equal(selectedChoice, "Custom");
    const empty = controls.choiceField("Mode", "", () => {}, ["Default", "Custom"]);
    assert.equal(empty.children[1].children[0].value, "");
    assert.equal(api.create(document, () => true).field("Locked", "x", () => {}).children[1].disabled, true);
    assert.equal(api.create(document, () => true).choiceField("Locked", "x", () => {}, ["x"]).children[1].disabled, true);
  });

  it("exports every current uGUI and IMGUI palette block", () => {
    const source = readFileSync("media/ui-builder.js", "utf8");
    const uguiCatalog = source.split("const uguiPaletteCatalog = ")[1]?.split("const imguiPaletteCatalog = ")[0] ?? "";
    const imguiCatalog = source.split("const imguiPaletteCatalog = ")[1]?.split("const palette = ")[0] ?? "";
    const uiguiTypes = [...uguiCatalog.matchAll(/\['([A-Za-z][A-Za-z0-9]*)', '[^']*'\]/g)].map(match => match[1]);
    const imguiTypes = [...imguiCatalog.matchAll(/\['([A-Za-z][A-Za-z0-9]*)', '[^']*'\]/g)].map(match => match[1]);
    for (const [target, types, unsupportedMessage] of [
      ["ugui", uiguiTypes, "needs a custom uGUI implementation"],
      ["imgui", imguiTypes.filter(type => !type.startsWith("GUI")), "needs a custom IMGUI implementation"],
    ] as const) {
      const root = normalizeUiTree({
        type: "Panel", children: types.map(type => ({ type, name: type, text: type, value: "", attributes: {}, children: [] })),
      });
      const generated = generateUiCode(target, root, "PaletteCoverage");
      assert.doesNotMatch(generated, new RegExp(unsupportedMessage), `${target} palette contains an unimplemented block`);
    }
    const fixedTypes = imguiTypes.filter(type => type.startsWith("GUI"));
    const fixedRoot = normalizeUiTree({ type: "Layout", children: [{ type: "GUIArea", attributes: { width: "1280", height: "720" }, children: fixedTypes.filter(type => type !== "GUIArea").map(type => ({ type, name: type, text: type, value: "", attributes: {}, children: [] })) }] });
    const fixedGenerated = generateUiCode("imgui", fixedRoot, "FixedPaletteCoverage");
    assert.doesNotMatch(fixedGenerated, /Unsupported fixed-position IMGUI block/);
    assert.match(fixedGenerated, /GUI\.BeginGroup\(new Rect\(0f, 0f, 1280f, 720f\)\)/);
    assert.match(fixedGenerated, /GUI\.SelectionGrid\(/);
    assert.match(fixedGenerated, /GUI\.HorizontalScrollbar\(/);
    assert.match(fixedGenerated, /GUI\.Window\(windowId\d+, _[A-Za-z0-9_]+WindowRect/);
    assert.match(fixedGenerated, /GUI\.DragWindow\(new Rect\(0f, 0f, 100000f, 24f\)\)/);
    assert.match(fixedGenerated, /GUI\.VerticalSlider\([^\n]*, 100f, 0f\)/);
    assert.match(fixedGenerated, /new Rect\(24f, 24f, 220f, 36f\)/);
    assert.match(fixedGenerated, /float designScale = Mathf\.Min\(Screen\.width \/ 1280f, Screen\.height \/ 720f\)/);
    assert.match(fixedGenerated, /GUI\.matrix = previousMatrix/);
    assert.match(fixedGenerated, /finally[\s\S]{0,80}GUI\.EndGroup\(\);/);
    assert.doesNotMatch(fixedGenerated, /GUILayout\.BeginScrollView/);
    assert.throws(() => generateUiCode("imgui", normalizeUiTree({ type: "Layout", children: [{ type: "GUIArea", children: [] }, { type: "Button", children: [] }] }), "Mixed"), /one GUIArea/);
    assert.throws(() => generateUiCode("imgui", normalizeUiTree({ type: "Layout", children: [{ type: "VerticalGroup", children: [{ type: "GUIButton", children: [] }] }] }), "NestedMixed"), /cannot be mixed/);
    assert.throws(() => generateUiCode("imgui", normalizeUiTree({ type: "Layout", children: [{ type: "GUIArea", children: [{ type: "GUIStatus", children: [] }] }] }), "UnsupportedFixed"), /supported GUI controls/);
    const windowFixture = normalizeUiTree({ type: "Layout", children: [{ type: "GUIArea", children: [{ type: "GUIWindow", name: "Settings", text: "Settings", attributes: { x: "80", y: "60", width: "400", height: "280" }, children: [{ type: "GUIButton", text: "Apply", children: [] }] }] }] });
    const windowCode = generateUiCode("imgui", windowFixture, "WindowFixture");
    assert.match(windowCode, /private Rect _Settings_\d+WindowRect = new Rect\(80f, 60f, 400f, 280f\);/);
    assert.match(windowCode, /GUI\.BeginGroup\(new Rect\(0f, 24f, 400f, Mathf\.Max\(0f, 280f - 24f\)\)\)/);
    assert.match(windowCode, /GUI\.Button\(new Rect\(24f, 24f, 220f, 36f\), "Apply"\)/);
    assert.throws(() => generateUiCode("imgui", normalizeUiTree({ type: "Layout", children: [{ type: "GUIArea", children: [{ type: "GUIWindow", children: [{ type: "GUIWindow", children: [] }] }] }] }), "NestedWindows"), /supported GUI controls/);
    assert.doesNotMatch(generateUiCode("imgui", normalizeUiTree({ type: "Layout", children: [{ type: "GUIStatus", children: [] }] }), "CustomGUILayout"), /Fixed-position GUI blocks require/);
    const precisionFixture = normalizeUiTree({ type: "Layout", children: [{ type: "GUIArea", children: [
      { type: "GUIVerticalSlider", name: "SliderValue", value: "42.5", attributes: { minValue: "0", maxValue: "100" }, children: [] },
      { type: "GUIVerticalScrollbar", value: "24", attributes: { minValue: "0", maxValue: "100", size: "12" }, children: [] },
      { type: "GUISelectionGrid", name: "GridChoice", value: "2", attributes: { columns: "2.5", choices: "A,B,C" }, children: [] },
    ] }] });
    const precisionCode = generateUiCode("imgui", precisionFixture, "Precision");
    assert.match(precisionCode, /private float _SliderValue_\d+ = 42\.5f;/);
    assert.ok(precisionCode.indexOf("private float _SliderValue_") < precisionCode.indexOf("private void OnGUI()"));
    assert.match(precisionCode, /GUI\.VerticalScrollbar\([^\n]*, 100f, 0f\)/);
    assert.match(precisionCode, /GUI\.SelectionGrid\([^\n]*, 2\)/);
    assert.match(precisionCode, /private int _GridChoice_\d+ = 2;/);
    assert.doesNotMatch(precisionCode, /GUI\.SelectionGrid\([^\n]*, 2\.5\)/);
  });

  it("renders common UI Toolkit and portable controls as control previews", () => {
    const source = readFileSync("media/ui-preview.js", "utf8");
    const builder = readFileSync("media/ui-builder.js", "utf8");
    const moduleShim: { exports: unknown } = { exports: {} };
    runInNewContext(source, { module: moduleShim });
    const browserGlobal: Record<string, unknown> = {};
    runInNewContext(source, { globalThis: browserGlobal, window: browserGlobal });
    assert.equal(typeof (browserGlobal.GregUiPreview as { createControl?: unknown })?.createControl, "function");
    const api = moduleShim.exports as {
      createControl(document: unknown, node: { localName: string; getAttribute(name: string): string | null }, isTrueAttribute: (node: unknown, name: string) => boolean, directText?: string, portable?: boolean, budget?: { remainingChoices: number }, ugui?: boolean): any;
    };
    const document = {
      createElement(tagName: string) {
        return {
          tagName, className: "", classList: { add(value: string) { this.value = value; this.added.push(value); }, value: "", added: [] as string[] }, children: [] as any[], value: "", textContent: "", disabled: false,
          append(...children: any[]) { this.children.push(...children); },
          setAttribute() {},
          style: { values: {} as Record<string, string>, setProperty(key: string, value: string) { this.values[key] = value; } },
        };
      },
    };
    const node = (localName: string, attributes: Record<string, string>) => ({
      localName,
      getAttribute(name: string) { return Object.hasOwn(attributes, name) ? attributes[name] : null; },
    });
    const isTrueAttribute = (element: any, name: string) => element.getAttribute(name)?.trim().toLowerCase() === "true";
    const button = api.createControl(document, node("Button", { text: "Apply" }), isTrueAttribute);
    assert.equal(button.children[0].tagName, "button");
    assert.equal(button.children[0].textContent, "Apply");
    assert.equal(button.children[0].disabled, true);
    const password = api.createControl(document, node("TextField", { value: "private", password: "True", multiline: "true" }), isTrueAttribute);
    assert.equal(password.children[0].type, "password");
    assert.equal(password.children[0].value, "••••••••");
    assert.equal(JSON.stringify(password).includes("private"), false);
    const tmpPin = api.createControl(document, node("TMP_InputField", { value: "1234", contentType: "Pin" }), isTrueAttribute, "", true, { remainingChoices: 64 }, true);
    assert.equal(tmpPin.children[0].type, "password");
    assert.equal(JSON.stringify(tmpPin).includes("1234"), false);
    const tmpCaption = api.createControl(document, node("TextMeshProUGUI", { text: "<b>Literal preview</b>" }), isTrueAttribute, "", true, { remainingChoices: 64 }, true);
    assert.equal(tmpCaption.children[0].textContent, "<b>Literal preview</b>");
    const toggle = api.createControl(document, node("Toggle", { text: "Ready", value: " True " }), isTrueAttribute, "", true);
    assert.equal(toggle.children[0].children[0].checked, false);
    const dropdown = api.createControl(document, node("DropdownField", { choices: "One,Two", value: "Other" }), isTrueAttribute);
    assert.deepEqual(dropdown.children[0].children.map((option: any) => option.value), ["One", "Two", "Other"]);
    const slider = api.createControl(document, node("Slider", { "low-value": "200", "high-value": "300", value: "250" }), isTrueAttribute);
    assert.equal(slider.children[0].type, "range");
    assert.equal(slider.children[0].min, "200");
    assert.equal(slider.children[0].max, "300");
    assert.equal(slider.children[0].value, "250");
    const minmax = api.createControl(document, node("MinMaxSlider", { "low-limit": "5", "high-limit": "25", "min-value": "10", "max-value": "20" }), isTrueAttribute);
    assert.deepEqual(minmax.children.map((input: any) => [input.min, input.max, input.value]), [["5", "25", "10"], ["5", "25", "20"]]);
    const progress = api.createControl(document, node("ProgressBar", { "low-value": "50", "high-value": "150", value: "100" }), isTrueAttribute);
    assert.equal(progress.children[0].value, 0.5);
    assert.equal(api.createControl(document, node("ProgressBar", {}), isTrueAttribute).children[0].value, 0);
    assert.equal(api.createControl(document, node("ProgressBar", { value: "50" }), isTrueAttribute).children[0].value, 0.5);
    const extremeProgress = api.createControl(document, node("ProgressBar", { "low-value": "-1.7e308", "high-value": "1.7e308", value: "0" }), isTrueAttribute);
    assert.equal(extremeProgress.children[0].value, 0.5);
    const unusualHelp = api.createControl(document, node("HelpBox", { "message-type": "warning extra", text: "Note" }), isTrueAttribute);
    assert.equal(unusualHelp.classList.value, "preview-help-info");
    const image = api.createControl(document, node("Image", { spriteResource: "UI/Confirm" }), isTrueAttribute);
    assert.equal(image.className, "preview-control");
    assert.equal(image.children[1].textContent, "UI/Confirm");
    const verticalScrollbar = api.createControl(document, node("VerticalScrollbar", { minValue: "2", maxValue: "8", value: "4", size: "3" }), isTrueAttribute, "", true);
    assert.equal(verticalScrollbar.classList.value, "preview-range-vertical");
    assert.equal(verticalScrollbar.children[0].min, "2");
    assert.match(verticalScrollbar.children[1].textContent, /Thumb size 3 · approximate preview/);
    const fixedVertical = api.createControl(document, node("GUIVerticalSlider", { minValue: "0", maxValue: "10", value: "8" }), isTrueAttribute, "", true);
    assert.ok(fixedVertical.children[0].classList.added.includes("vertical"));
    assert.ok(Math.abs(parseFloat(fixedVertical.children[0].children[0].style.values.top) - 13.33333) < .001);
    const defaultFixedSlider = api.createControl(document, node("GUIHorizontalSlider", { minValue: "0", maxValue: "100" }), isTrueAttribute, "", true);
    assert.equal(defaultFixedSlider.children[0].title, "50");
    const fixedScrollbar = api.createControl(document, node("GUIHorizontalScrollbar", { minValue: "0", maxValue: "200", value: "75", size: "50" }), isTrueAttribute, "", true);
    assert.equal(fixedScrollbar.children[0].children[0].style.values.width, "25%");
    assert.equal(fixedScrollbar.children[0].children[0].style.values.left, "37.5%");
    const budget = { remainingChoices: 3 };
    const longChoices = api.createControl(document, node("DropdownField", { choices: Array.from({ length: 100 }, (_, index) => `Item ${index}`).join(",") }), isTrueAttribute, "", false, budget);
    assert.equal(longChoices.children[0].children.length, 3);
    const nextChoices = api.createControl(document, node("DropdownField", { choices: "A,B" }), isTrueAttribute, "", false, budget);
    assert.equal(nextChoices.children[0].children.length, 0);
    assert.match(nextChoices.children[1].textContent, /Choice preview limited/);
    const customBudget = { remainingChoices: 2 };
    const customWithinBudget = api.createControl(document, node("DropdownField", { choices: "A", value: "Other" }), isTrueAttribute, "", false, customBudget);
    assert.deepEqual(customWithinBudget.children[0].children.map((option: any) => option.value), ["A", "Other"]);
    assert.equal(customBudget.remainingChoices, 0);
    const customLimitedBudget = { remainingChoices: 1 };
    const customLimited = api.createControl(document, node("DropdownField", { choices: "A,B", value: "Other" }), isTrueAttribute, "", false, customLimitedBudget);
    assert.equal(customLimited.children[0].children.length, 1);
    assert.match(customLimited.children[1].textContent, /Other/);
    const radioLimited = api.createControl(document, node("RadioButtonGroup", { choices: "A,B,C" }), isTrueAttribute, "", false, customLimitedBudget);
    assert.equal(radioLimited.children.length, 1);
    assert.match(radioLimited.children[0].textContent, /Choice preview limited/);
    const stylesheet = readFileSync("media/ui-builder.css", "utf8");
    assert.match(stylesheet, /body\.vscode-high-contrast\s*\{/);
    assert.match(stylesheet, /body\.vscode-high-contrast-light\s*\{/);
    assert.match(stylesheet, /\.preview-block:focus-visible/);
    assert.match(stylesheet, /\.preview-control \{ pointer-events:none; \}/);
    assert.match(builder, /event\.stopPropagation\(\)/);
    assert.match(builder, /pendingPreviewFocusId = previewId/);
    assert.match(builder, /canvas\.querySelector\(`\[data-preview-id=/);
    assert.match(builder, /event\.repeat \|\| selected === node/);
  });
});

const sample = {
  type: "ui:UXML", children: [
    { type: "ui:VisualElement", name: "screen", className: "row", style: "flex-direction: row; width: 640px;", children: [
      { type: "ui:Label", text: "Ready \"now\"", children: [] },
      { type: "ui:Button", name: "continue", text: "Continue", children: [] },
      { type: "ui:TextField", name: "player-name", value: "Greg", children: [] },
      { type: "ui:ScrollView", children: [{ type: "ui:Toggle", text: "Enabled", children: [] }] },
    ] },
  ],
};

describe("normalizeUiTree", () => {
  it("keeps only bounded source fields and normalizes namespace prefixes", () => {
    const tree = normalizeUiTree(sample);
    assert.equal(tree.children[0].type, "VisualElement");
    assert.equal(tree.children[0].children[0].text, 'Ready "now"');
    assert.equal(tree.children[0].children[2].value, "Greg");
  });

  it("rejects invalid fields and excessive depth", () => {
    assert.throws(() => normalizeUiTree({ type: "Bad Type", children: [] }));
    assert.throws(() => normalizeUiTree({ type: "Button", text: 12, children: [] }));
    let deep: Record<string, unknown> = { type: "Label", children: [] };
    for (let i = 0; i < 66; i++) deep = { type: "VisualElement", children: [deep] };
    assert.throws(() => normalizeUiTree(deep));
  });

  it("preserves bounded, plain component attributes for portable layouts", () => {
    const tree = normalizeUiTree(JSON.parse('{"type":"Panel","attributes":{"spacing":"12","__proto__":"safe"},"children":[]}'));
    assert.equal(tree.attributes.spacing, "12");
    assert.equal(tree.attributes["__proto__"], "safe");
    assert.equal(Object.getPrototypeOf(tree.attributes), null);
    assert.throws(() => normalizeUiTree({ type: "Panel", attributes: { value: 2 }, children: [] }));
    assert.throws(() => normalizeUiTree({ type: "Panel", attributes: Object.fromEntries(Array.from({ length: 129 }, (_, i) => [`field${i}`, "x"])), children: [] }));
    const withComponents = normalizeUiTree({ type: "Panel", components: [{ type: "UnityEngine.UI.Outline", attributes: { effectDistanceX: "2" } }], children: [] });
    assert.equal(withComponents.components[0].type, "UnityEngine.UI.Outline");
    assert.equal(withComponents.components[0].attributes.effectDistanceX, "2");
    assert.throws(() => normalizeUiTree({ type: "Panel", components: [{ type: "Outline); evil (" }], children: [] }));
  });
});

describe("generateUiCode", () => {
  const tree = normalizeUiTree(sample);

  it("generates IMGUI calls, stable state fields and escaped C# literals", () => {
    const code = generateUiCode("imgui", tree, "6 bad-name");
    assert.match(code, /public sealed class GregGenerated_Greg6_bad_name_Imgui_Screen/);
    assert.match(code, /GUILayout\.BeginHorizontal/);
    assert.match(code, /GUILayout\.BeginScrollView/);
    assert.match(code, /GUILayout\.TextField/);
    assert.match(code, /private string _player_name_4 = "Greg";/);
    assert.match(code, /OnButton\d+Clicked\(\)/);
    assert.match(code, /Ready \\\"now\\\"/);
    assert.match(code, /Generated layout starter: stylesheet selectors, event\/data bindings, assets and system-specific attributes may need manual setup/);
  });

  it("exports IMGUI repeat buttons and horizontal/vertical scrollbars with persistent values", () => {
    const tree = normalizeUiTree({ type: "UXML", children: [
      { type: "RepeatButton", name: "hold", text: "Hold", children: [] },
      { type: "HorizontalScrollbar", name: "horizontal", attributes: { minValue: "2", maxValue: "18", size: "3" }, value: "6", children: [] },
      { type: "VerticalScrollbar", name: "vertical", attributes: { minValue: "-5", maxValue: "25", size: "2" }, value: "4", children: [] },
    ] });
    const code = generateUiCode("imgui", tree, "ImguiControls");
    assert.match(code, /GUILayout\.RepeatButton\("Hold"\)/);
    assert.match(code, /OnRepeatButton\d+Held\(\)/);
    assert.match(code, /GUILayout\.HorizontalScrollbar\(_horizontal_\d+, Mathf\.Min\(3f, Mathf\.Abs\(18f - 2f\)\), 2f, 18f\)/);
    assert.match(code, /GUILayout\.VerticalScrollbar\(_vertical_\d+, Mathf\.Min\(2f, Mathf\.Abs\(25f - -5f\)\), -5f, 25f\)/);
    assert.match(code, /private float _horizontal_\d+ = 6f;/);
    assert.match(code, /private float _vertical_\d+ = 4f;/);
  });

  it("exports native GUILayout dimensions, stretch, scroll visibility and choice geometry", () => {
    const tree = normalizeUiTree({ type: "Layout", children: [
      { type: "HorizontalGroup", attributes: { layoutWidth: "640.5", layoutMinWidth: "300", layoutExpandWidth: "false",
        layoutMinHeight: "24", layoutMaxHeight: "10", layoutExpandHeight: "TRUE" }, children: [
        { type: "SelectionGrid", name: "rack-filter", value: "2", attributes: { choices: "All,New,Old", columns: "2" }, style: "width:240px;", children: [] },
        { type: "Button", text: "Details", attributes: { layoutWidth: "5; invalid code", layoutExpandHeight: "false", guiFontSize: "16" }, children: [] },
      ] },
      { type: "ScrollView", name: "history", attributes: { layoutHeight: "200", alwaysShowVertical: "True" }, children: [] },
    ] });
    const output = generateUiCode("imgui", tree, "NativeLayout");
    assert.match(output, /BeginHorizontal\(GUI.skin.box, _options\d+ \?\?= new GUILayoutOption\[\] \{ GUILayout.Width\(640.5f\), GUILayout.MinHeight\(24f\), GUILayout.MaxHeight\(24f\), GUILayout.ExpandHeight\(true\) \}\)/);
    const statements = output.split("\n").filter(line => !line.trimStart().startsWith("//")).join("\n");
    assert.doesNotMatch(statements, /GUILayout.MinWidth|GUILayout.ExpandWidth|5; invalid code/);
    assert.match(output, /private int _rack_filter_\d+ = 2;/i);
    assert.match(output, /GUILayout.SelectionGrid\([^\n]+, 2, _options\d+ \?\?= new GUILayoutOption\[\] \{ GUILayout.Width\(240f\)/);
    assert.match(output, /GUILayout.Button\("Details", _gregStyle\d+, _options\d+ \?\?= new GUILayoutOption\[\] \{ GUILayout.ExpandHeight\(false\)/);
    assert.match(output, /BeginScrollView\(_history_\d+Scroll, false, true, _options\d+ \?\?= new GUILayoutOption\[\] \{ GUILayout.Height\(200f\)/);
  });

  it("exports fixed IMGUI for Data Center with available primitives", () => {
    const tree = normalizeUiTree({ type: "Layout", children: [
      { type: "GUIArea", children: [
        { type: "GUILabel", text: "Rack status", attributes: { guiFontSize: "16", guiTextColor: "#3af" }, children: [] },
        { type: "GUISelectionGrid", name: "rack-filter", value: "2", attributes: { choices: "All,New,Old", columns: "2" }, children: [] },
        { type: "GUIButton", text: "Open", children: [] },
      ] },
    ] });
    const output = generateUiCode("imgui-game", tree, "GameTools");
    assert.match(output, /class GregGenerated_GameTools_DataCenterImgui_Screen\s*\{/);
    assert.match(output, /public void Draw\(\)/);
    assert.match(output, /new GUIStyle\(\);/);
    assert.match(output, /GUI\.Label\(/);
    assert.match(output, /DrawControl\(cell, firstId \+ index, choices\[index\], selected == index, cellStyle\)/);
    assert.match(output, /public void ResetInput\(\)/);
    assert.doesNotMatch(output, /GUI\.(?:Button|RepeatButton|Toggle)\(/);
    assert.match(output, /using UnityEngine\.InputSystem;/);
    assert.match(output, /if \(AcceptPointer\(cell, firstId \+ index\)\) selected = index;/);
    assert.match(output, /_pointerBounds\.Contains\(_pointer\) && rect\.Contains\(_pointer\)/);
    assert.match(output, /_pointerFrame != frame/);
    assert.match(output, /Application\.isFocused && GUI\.enabled/);
    assert.match(output, /private int _rack_filter_\d+ = 2;/);
    assert.match(output, /GUI\.matrix = previousMatrix/);
    assert.doesNotMatch(output, /GUILayout\.|GUI\.SelectionGrid\(|GUI\.Toolbar\(/);
    assert.throws(() => generateUiCode("imgui-game", normalizeUiTree({ type: "Layout", children: [{ type: "Button", children: [] }] }), "Flow"), /fixed GUIArea/);
    tree.children[0].children.push(normalizeUiTree({ type: "GUITextArea", children: [] }));
    assert.match(generateUiCode("imgui-game", tree, "Input"), /TextMode\.Multiline/);
    assert.match(generateUiCode("imgui", tree, "Unity"), /GUI\.TextArea\(/);
  });

  it("exports fixed Data Center ranges with clamped editable values and pointer capture", () => {
    const tree = normalizeUiTree({ type: "Layout", children: [
      { type: "GUIArea", children: [
        { type: "GUIHorizontalSlider", name: "volume", value: "500", attributes: { minValue: "-20", maxValue: "80" }, children: [] },
        { type: "GUIVerticalScrollbar", name: "rack", value: "90", attributes: { minValue: "100", maxValue: "-30", size: "20" }, children: [] },
        { type: "GUIHorizontalScrollbar", name: "empty", value: "0", attributes: { minValue: "-0.1", maxValue: "100", size: "10000" }, children: [] },
      ] },
    ] });
    const output = generateUiCode("imgui-game", tree, "GameTools");
    assert.match(output, /private float _volume_2 = 80f;/);
    assert.match(output, /public float rack_3Value .*Mathf\.Clamp\(value, -30f, 80f\)/);
    assert.match(output, /DrawRange\(new Rect\([^)]+\), _rack_3, -30f, 80f, 195, true, true,/);
    assert.match(output, /DrawRange\(new Rect\([^)]+\), _empty_4, -0.1f, -0.1f, 260, false, true, 1f\)/);
    assert.match(output, /_pressed == id && \(_held \|\| _up\)/);
    assert.doesNotMatch(output, /GUI\.(?:Horizontal|Vertical)(?:Slider|Scrollbar)\(/);
    assert.match(generateUiCode("imgui", tree, "UnityTools"), /GUI\.VerticalScrollbar\(/);
  });

  it("exports movable Data Center windows with clipped local controls", () => {
    const tree = normalizeUiTree({ type: "Layout", children: [
      { type: "GUIArea", children: [
        { type: "GUIWindow", name: "Settings", text: "Settings", attributes: { x: "64", y: "72", guiFontSize: "16" }, children: [
          { type: "GUIButton", name: "Apply", children: [] },
          { type: "GUIHorizontalSlider", name: "Volume", children: [] },
        ] },
      ] },
    ] });
    const output = generateUiCode("imgui-game", tree, "GameTools");
    assert.match(output, /public Rect Settings_2Bounds => _Settings_2WindowRect;/);
    assert.match(output, /DrawWindow\(_Settings_2WindowRect, 130, "Settings", _gregStyle2\)/);
    assert.match(output, /gregStyleBase2 = GUI\.skin\.label/);
    assert.match(output, /EnterWindowContent\(windowContent2\);/);
    assert.match(output, /finally\s*\{\s*_pointer = previousPointer2;\s*_pointerBounds = previousBounds2;\s*GUI\.EndGroup\(\);/);
    assert.match(output, /_pointer -= content\.position/);
    assert.match(output, /_pressed = id \+ 1/);
    assert.match(output, /private float DrawRange/);
    assert.doesNotMatch(output, /GUI\.(?:DragWindow|Window|HorizontalSlider)\(/);
    assert.match(generateUiCode("imgui", tree, "UnityTools"), /GUI\.DragWindow\(/);
  });

  it("exports bounded editable text with owned keyboard focus in Data Center", () => {
    const tree = normalizeUiTree({ type: "Layout", children: [
      { type: "GUIArea", children: [
        { type: "GUIWindow", name: "Settings", children: [
          { type: "GUITextField", name: "Hostname", value: "A😀", attributes: { maxLength: "8" }, children: [] },
        ] },
      ] },
    ] });
    const output = generateUiCode("imgui-game", tree, "GameTools");
    assert.match(output, /class GregGenerated_GameTools_DataCenterImgui_Screen : System\.IDisposable\s*\{/);
    assert.match(output, /public string Hostname_3Value \{ get => _Hostname_3\.Value/);
    assert.match(output, /new TextEntry\("[^"\n]+", 8\)/);
    assert.match(output, /if \(_disposed\) return;/);
    assert.match(output, /keyboard\.add_onTextInput\(_textListener\)/);
    assert.match(output, /keyboard\.remove_onTextInput\(_textListener\)/);
    assert.match(output, /_queuedText\.Length < entry\.Limit/);
    assert.match(output, /_pointerFrame == _textFrame && _down/);
    assert.match(output, /InsertText\(entry, _queuedText\[index\]\)/);
    assert.match(output, /char.IsHighSurrogate/);
    assert.match(output, /DelegateSupport\.ConvertDelegate/);
    assert.doesNotMatch(output, /GUI\.TextField\(/);
    assert.match(generateUiCode("imgui", tree, "UnityTools"), /GUI\.TextField\(new Rect\([^)]+\), _Hostname_3, 8\)/);
  });

  it("exports multiline and masked text while dropping authored password values from the game code", () => {
    const tree = normalizeUiTree({ type: "Layout", children: [
      { type: "GUIArea", children: [
        { type: "GUITextArea", name: "Notes", value: "A\r\nB", attributes: { maxLength: "64" }, children: [] },
        { type: "GUIPasswordField", name: "Token", value: "dummy initial secret", text: "dummy duplicate secret",
          attributes: { maxLength: "3", value: "dummy attribute secret", legacy: "dummy legacy secret" }, children: [] },
        { type: "GUITextField", name: "Alias", value: "dummy aliased secret",
          attributes: { maxLength: "6", password: " True " }, children: [] },
      ] },
    ] });
    const output = generateUiCode("imgui-game", tree, "GameTools");
    assert.match(output, /new TextEntry\("A\\r\\nB", 64, TextMode\.Multiline\)/);
    assert.match(output, /new TextEntry\(string.Empty, 3, TextMode\.Password\)/);
    assert.match(output, /new TextEntry\(string.Empty, 6, TextMode\.Password\)/);
    assert.match(output, /entry\.Mode == TextMode\.Password \|\| !entry\.HasSelection\) return true;/);
    assert.match(output, /GUIUtility\.systemCopyBuffer = entry\.Value\.Substring\(entry\.SelectionStart/);
    assert.match(output, /NormalizeText\(clipboard, room, entry\.Mode, 65_536\)/);
    assert.match(output, /keyboard\.leftShiftKey\.isPressed/);
    assert.match(output, /DrawTextSelection\(entry, paint, area/);
    assert.match(output, /CommitTextPointer\(\);/);
    assert.match(output, /_pressed == _textPointerId\)\s+FocusText\(_textPointerTarget, _textPointerCaret, _textPointerRow\)/);
    assert.match(output, /MoveCaret\(entry, TextIndexAt\(entry, paint, entry\.Rows\[row\], _pointer\.x - area\.x \+ entry\.ScrollX\), true, row\)/);
    assert.match(output, /if \(char\.IsLowSurrogate\(value\[middle\]\)\) middle--/);
    const slash = String.fromCharCode(92);
    assert.ok(output.includes("'"+slash+"n'") && output.includes("'"+slash+"0'"));
    assert.ok(!output.includes(String.fromCharCode(0)));
    assert.match(output, /new GUIContent\(masked \? MaskText\(entry\.Value, row\.End\) : entry\.Value\.Substring\(row\.Start, row\.End - row\.Start\)\)/);
    assert.match(output, /masked \? MaskText\(value, end\) : value\.Substring\(start, end - start\)/);
    assert.match(output, /MoveTextLine\(entry, up\)/);
    assert.match(output, /InsertText\(entry, "\\n"\)/);
    assert.doesNotMatch(output, /dummy (?:initial|duplicate|attribute|legacy|aliased) secret|GUI\.(?:PasswordField|TextArea)\(/);
    const unity = generateUiCode("imgui", tree, "UnityTools");
    assert.match(unity, /GUI\.PasswordField\(new Rect\([^)]+\), _Token_3, '\*', 3\)/);
    assert.match(unity, /GUI\.TextArea\(new Rect\([^)]+\), _Notes_2, 64\)/);
  });

  it("generates uGUI component hierarchy and control wiring", () => {
    const code = generateUiCode("ugui", tree, "My Screen");
    assert.match(code, /GetComponentInParent<Canvas>/);
    assert.match(code, /HorizontalLayoutGroup/);
    assert.match(code, /ScrollRect/);
    assert.match(code, /ContentSizeFitter/);
    assert.match(code, /Toggle/);
    assert.match(code, /InputField/);
    assert.match(code, /element\d+Input\.SetTextWithoutNotify\("Greg"\)/);
    assert.match(code, /public sealed class GregGenerated_My_Screen_Ugui_Screen/);
    assert.match(code, /onClick\.AddListener/);
    assert.match(code, /GregGeneratedDefaultFont\(\)/);
    assert.match(code, /LegacyRuntime\.ttf/);
    assert.match(code, /_generatedRoot != null\) Destroy\(_generatedRoot\.gameObject\)/);
    assert.match(code, /0\.16f, 0\.23f, 0\.32f/);
  });

  it("generates a configurable fullscreen uGUI Canvas and CanvasScaler", () => {
    const canvas = normalizeUiTree({ type: "UXML", children: [{ type: "Canvas", name: "Fullscreen", attributes: {
      renderMode: "ScreenSpaceOverlay", pixelPerfect: "true", sortingOrder: "4",
    }, components: [
      { type: "CanvasScaler", attributes: { uiScaleMode: "ScaleWithScreenSize", referenceResolutionX: "2560", referenceResolutionY: "1440", screenMatchMode: "Expand" } },
      { type: "GraphicRaycaster", attributes: {} },
    ], children: [{ type: "Panel", children: [{ type: "Label", text: "Main menu", children: [] }] }] }] });
    const code = generateUiCode("ugui", canvas, "Fullscreen");
    assert.match(code, /AddComponent<Canvas>\(\)/);
    assert.match(code, /\.renderMode = RenderMode\.ScreenSpaceOverlay/);
    assert.match(code, /AddComponent<CanvasScaler>\(\)/);
    assert.match(code, /\.referenceResolution = new Vector2\(2560f, 1440f\)/);
    assert.match(code, /CanvasScaler\.ScreenMatchMode\.Expand/);
    assert.match(code, /AddComponent<GraphicRaycaster>\(\)/);
    assert.match(code, /if \(bindActions\) element1\.SetParent\(null, false\); \/\/ Overlay Canvas must be at the top level/);
    assert.match(code, /var root = BuildLayout\(host\.transform, false\)\.gameObject/);
    assert.doesNotMatch(code, /Attach this generated screen beneath a Canvas/);
    assert.match(code, /Main menu/);
  });

  it("uses the same uGUI hierarchy for runtime and an editor-only prefab bake", () => {
    const layout = normalizeUiTree({ type: "UXML", children: [
      { type: "Button", name: "Confirm", children: [] },
    ] });
    const code = generateUiCode("ugui", layout, "Workspace");
    assert.match(code, /_generatedRoot = BuildLayout\(transform, true\)/);
    assert.match(code, /if \(bindActions\) element1Button\.onClick\.AddListener\(/);
    assert.match(code, /#if UNITY_EDITOR[\s\S]*ContextMenu\("GregUI\/Bake Editable Prefab"\)/);
    assert.match(code, /host\.SetActive\(false\);[\s\S]*BuildLayout\(canvas, false\)/);
    assert.match(code, /SaveAsPrefabAsset\(root, UnityEditor\.AssetDatabase\.GenerateUniqueAssetPath\(path\)\)/);
    assert.match(code, /finally[\s\S]*ClosePreviewScene\(scene\)/);
    assert.doesNotMatch(code, /Bake project components/);
    assert.doesNotMatch(generateUiCode("imgui", layout, "Workspace"), /Bake Editable Prefab/);
    const custom = normalizeUiTree({ type: "UXML", children: [
      { type: "Panel", components: [{ type: "Game.EditorAwareComponent" }], children: [] },
    ] });
    const customCode = generateUiCode("ugui", custom, "Custom");
    const prompt = customCode.slice(customCode.indexOf("DisplayDialog"), customCode.indexOf("var asset = BakePrefabAsset(path)"));
    assert.match(prompt, /Game\.EditorAwareComponent/);
    assert.match(prompt, /"Cancel"\)\)[\s\S]*return/);
    const standardStack = normalizeUiTree({ type: "UXML", children: [
      { type: "Panel", components: [{ type: "Image" }], children: [] },
    ] });
    const standardCode = generateUiCode("ugui", standardStack, "BuiltIn");
    assert.match(standardCode, /AddComponent<global::UnityEngine\.UI\.Image>\(\)/);
    assert.doesNotMatch(standardCode, /Bake project components/);
  });

  it("keeps imported RectTransform geometry, active state and parent layout behaviour", () => {
    const data = normalizeUiTree({ type: "UXML", children: [
      { type: "Rect", name: "Original", attributes: {
        "data-gregui-active": "false", "data-gregui-use-parent-layout": "true", "data-gregui-position-x": "32",
      }, children: [
        { type: "Text", text: "", attributes: { color: "#cc3344", fontSize: "18", alignment: "LowerRight" }, children: [] },
      ] },
    ] });
    const source = generateUiCode("ugui", data, "UnityImport");
    assert.match(source, /element1\.gameObject\.SetActive\(false\)/);
    assert.match(source, /element1\.anchoredPosition = new Vector2\(32f, element1\.anchoredPosition\.y\)/);
    assert.doesNotMatch(source, /element1RectLayout/);
    assert.match(source, /element2Text\.alignment = TextAnchor\.LowerRight/);
    assert.match(source, /element2Text\.fontSize = 18/);
    assert.match(source, /element2Text\.text = ""/);
  });

  it("binds imported uGUI reference IDs after creating the linked objects", () => {
    const node = (nodeId: string, type = "Rect", components: unknown[] = [], children: unknown[] = []) => ({
      type, attributes: { "data-gregui-object-id": nodeId }, components, children,
    });
    const root = normalizeUiTree({ type: "UXML", children: [
      node("scroll", "Rect", [{ type: "UnityEngine.UI.ScrollRect", attributes: {
        contentRef: "content", viewportRef: "viewport", verticalScrollbarRef: "bar", horizontalScrollbarRef: "removed",
      } }], [node("viewport", "Rect", [], [node("content")])]),
      node("bar", "Rect", [{ type: "UnityEngine.UI.Scrollbar", attributes: {
        handleRectRef: "handle", targetGraphicRef: "handle",
      } }], [node("handle", "Image", [{ type: "UnityEngine.UI.Button", attributes: { targetGraphicRef: "handle" } }])]),
      node("incompatible"),
    ] });
    const source = generateUiCode("ugui", root, "UnityLinks");
    const content = "element1Component1.content = element3;";
    assert.ok(source.indexOf(content) > source.indexOf("var element5 = "));
    assert.match(source, /element1Component1\.viewport = element2;/);
    assert.match(source, /element1Component1\.verticalScrollbar = element4\.GetComponent<global::UnityEngine\.UI\.Scrollbar>\(\);/);
    assert.match(source, /element4Component1\.handleRect = element5;/);
    assert.match(source, /element5Component1\.targetGraphic = element5\.GetComponent<global::UnityEngine\.UI\.Graphic>\(\);/);
    assert.match(source, /horizontalScrollbar has no target in this layout/);
    root.children[0].components[0].attributes.horizontalScrollbarRef = "incompatible";
    root.children[0].components[0].attributes.contentRef = "bar";
    const incompatible = generateUiCode("ugui", root, "Incompatible");
    assert.match(incompatible, /horizontalScrollbar has an incompatible target/);
    assert.match(incompatible, /content has an incompatible target/);
    assert.doesNotMatch(incompatible, /\.(?:content|horizontalScrollbar) = /);
    root.children[1].attributes["data-gregui-object-id"] = "scroll";
    assert.throws(() => generateUiCode("ugui", root, "Duplicate"), /Unity object IDs must be unique/);
  });

  it("emits CanvasScaler reference resolution as Unity's Vector2 property", () => {
    const tree = normalizeUiTree({ type: "UXML", children: [{ type: "Panel", components: [
      { type: "CanvasScaler", attributes: { referenceResolutionX: "1600", referenceResolutionY: "900" } },
    ], children: [] }] });
    const code = generateUiCode("ugui", tree, "Scaler");
    assert.match(code, /\.referenceResolution = new Vector2\(1600f, 900f\)/);
    assert.doesNotMatch(code, /referenceResolution[XY] =/);
  });

  it("generates system-specific uGUI and IMGUI block components", () => {
    const tree = normalizeUiTree({ type: "UXML", children: [
      { type: "Panel", name: "panel", style: "spacing: 10px;", children: [
        { type: "Text", text: "Title", children: [] },
        { type: "RawImage", children: [] },
        { type: "Image", attributes: { spriteResource: `UI/Confirm"\\Icon`, preserveAspect: "true", raycastTarget: "false" }, children: [] },
        { type: "Image", attributes: { preserveAspect: "false" }, children: [] },
        { type: "Dropdown", text: "Mode", attributes: { choices: "A,B" }, children: [] },
      ] },
    ] });
    const ugui = generateUiCode("ugui", tree, "Blocks");
    assert.match(ugui, /VerticalLayoutGroup/);
    assert.match(ugui, /RawImage/);
    assert.ok(ugui.includes(String.raw`Resources.Load<Sprite>("UI/Confirm\"\\Icon");`));
    assert.match(ugui, /Image\.preserveAspect = true/);
    const legacyBooleanTree = normalizeUiTree({ type: "UXML", children: [{ type: "Image", attributes: { preserveAspect: "True" }, children: [] }] });
    assert.match(generateUiCode("ugui", legacyBooleanTree, "LegacyBoolean"), /Image\.preserveAspect = true/);
    const defaultImage = normalizeUiTree({ type: "UXML", children: [{ type: "Image", children: [] }] });
    assert.match(generateUiCode("ugui", defaultImage, "ImageDefault"), /Image\.preserveAspect = true/);
    assert.match(ugui, /Image\.raycastTarget = false/);
    assert.match(ugui, /Image\.preserveAspect = false/);
    assert.match(ugui, /Image\.raycastTarget = true/);
    assert.match(ugui, /Dropdown\.AddOptions\(new System\.Collections\.Generic\.List<string> \{ "A", "B" \}\)/);
    const imguiTree = normalizeUiTree({ type: "UXML", children: [
      { type: "Window", text: "Settings", children: [{ type: "TextArea", value: "Notes", children: [] }, { type: "PasswordField", value: "secret", children: [] }] },
      { type: "HorizontalGroup", children: [{ type: "Toolbar", attributes: { choices: "A,B,C" }, children: [] }, { type: "FlexibleSpace", children: [] }] },
    ] });
    const imgui = generateUiCode("imgui", imguiTree, "Blocks");
    assert.match(imgui, /GUI\.Window\(/);
    assert.match(imgui, /GUILayout\.TextArea/);
    assert.match(imgui, /GUILayout\.PasswordField\([^\n]+, '\*'\)/);
    assert.match(imgui, /GUILayout\.Toolbar\([^\n]+new string\[\] \{ "A", "B", "C" \}\)/);
    assert.match(imgui, /GUILayout\.FlexibleSpace/);
    const inherited = generateUiCode("ugui", normalizeUiTree({ type: "UXML", children: [{ type: "toString", children: [] }] }), "Safe");
    assert.match(inherited, /Unity control "toString" needs a custom uGUI implementation/);
    assert.doesNotMatch(inherited, /AddComponent<function/);
  });

  it("exports editable uGUI RectTransform anchors, pivot, position, size and offsets", () => {
    const tree = normalizeUiTree({
      type: "UXML",
      children: [{
        type: "Panel",
        name: "positioned-panel",
        attributes: {
          "data-gregui-rect-mode": "offsets",
          "data-gregui-anchor-min-x": "0", "data-gregui-anchor-min-y": "0",
          "data-gregui-anchor-max-x": "1", "data-gregui-anchor-max-y": "1",
          "data-gregui-pivot-x": "0.25", "data-gregui-pivot-y": "0.75",
          "data-gregui-position-x": "12", "data-gregui-position-y": "-8",
          "data-gregui-size-width": "640", "data-gregui-size-height": "360",
          "data-gregui-offset-min-x": "4", "data-gregui-offset-min-y": "5",
          "data-gregui-offset-max-x": "-6", "data-gregui-offset-max-y": "-7",
        },
        children: [],
      }],
    });
    const code = generateUiCode("ugui", tree, "RectTransform");
    assert.match(code, /element1\.anchorMin = new Vector2\(0f, 0f\)/);
    assert.match(code, /element1\.anchorMax = new Vector2\(1f, 1f\)/);
    assert.match(code, /element1\.pivot = new Vector2\(0\.25f, 0\.75f\)/);
    assert.match(code, /element1\.offsetMin = new Vector2\(4f, 5f\)/);
    assert.match(code, /element1\.offsetMax = new Vector2\(-6f, -7f\)/);
    assert.doesNotMatch(code, /element1\.anchoredPosition =/);
    assert.doesNotMatch(code, /element1\.sizeDelta =/);
    assert.match(code, /element1RectLayout\.ignoreLayout = true/);
    assert.match(code, /element1\.offsetMin = new Vector2\(4f, 5f\)/);
    assert.match(code, /var layout = generatedRoot\.gameObject\.AddComponent<VerticalLayoutGroup>/);
    const positioned = normalizeUiTree({ type: "UXML", children: [{ type: "Image", attributes: {
      "data-gregui-position-x": "1e2", "data-gregui-position-y": "-8",
      "data-gregui-size-width": "640", "data-gregui-size-height": "360",
    }, children: [] }] });
    const positionCode = generateUiCode("ugui", positioned, "AnchoredRect");
    assert.match(positionCode, /element1\.anchoredPosition = new Vector2\(100f, -8f\)/);
    assert.match(positionCode, /element1\.sizeDelta = new Vector2\(640f, 360f\)/);
    assert.doesNotMatch(positionCode, /element1\.offsetMin =/);
    const partialOffset = normalizeUiTree({ type: "UXML", children: [{ type: "Image", attributes: {
      "data-gregui-rect-mode": "offsets", "data-gregui-offset-min-x": "4",
    }, children: [] }] });
    const partialOffsetCode = generateUiCode("ugui", partialOffset, "PartialOffset");
    assert.match(partialOffsetCode, /element1\.offsetMin = new Vector2\(4f, element1\.offsetMin\.y\)/);
    const invalid = normalizeUiTree({ type: "UXML", children: [{ type: "Image", attributes: {
      "data-gregui-position-x": "not-a-number", "data-gregui-offset-min-x": "",
    }, children: [] }] });
    const invalidCode = generateUiCode("ugui", invalid, "InvalidRect");
    assert.doesNotMatch(invalidCode, /RectLayout\.ignoreLayout/);
    assert.doesNotMatch(invalidCode, /element1\.(?:anchorMin|anchorMax|pivot|anchoredPosition|sizeDelta|offsetMin|offsetMax) =/);
    const layoutElement = normalizeUiTree({ type: "UXML", children: [{
      type: "LayoutElement", style: "width: 240px; height: 48px;", components: [{ type: "LayoutElement", attributes: {} }], children: [],
    }] });
    const layoutElementCode = generateUiCode("ugui", layoutElement, "LayoutElementBlock");
    assert.match(layoutElementCode, /element1Component\.preferredWidth = 240f/);
    assert.doesNotMatch(layoutElementCode, /element1Component1\.preferredWidth/);
  });

  it("applies portable component values and layout settings with bounded numeric source", () => {
    const configured = normalizeUiTree({ type: "UXML", children: [
      { type: "GridLayout", attributes: { cellWidth: "128", cellHeight: "72", spacingX: "6", spacingY: "10", constraintCount: "3" }, children: [] },
      { type: "Toggle", value: "true", text: "Enabled", children: [] },
      { type: "CanvasGroup", attributes: { alpha: "0.65", interactable: "false", blocksRaycasts: "false" }, children: [] },
      { type: "Image", children: [] },
        { type: "Dropdown", text: "Mode", attributes: { choices: "First,Second" }, children: [] },
      { type: "Slider", value: "0.7", attributes: { minValue: "-2", maxValue: "4; Debug.Log(1)" }, children: [] },
      { type: "Container", components: [{ type: "VerticalLayoutGroup", attributes: {
        paddingLeft: "12", paddingRight: "18", paddingTop: "6", paddingBottom: "9", spacing: "5",
        childAlignment: "LowerRight", childScaleWidth: "true", childScaleHeight: "false", reverseArrangement: "true",
      } }], children: [] },
      { type: "Panel", components: [{ type: "VerticalLayoutGroup", attributes: {
        paddingLeft: "3", paddingRight: "4", paddingTop: "5", paddingBottom: "6", childAlignment: "MiddleCenter",
      } }], children: [] },
    ] });
    const code = generateUiCode("ugui", configured, "Configured");
    assert.match(code, /\.cellSize = new Vector2\(128f, 72f\)/);
    assert.match(code, /\.spacing = new Vector2\(6f, 10f\)/);
    assert.match(code, /\.constraintCount = Mathf\.RoundToInt\(3f\)/);
    assert.match(code, /Toggle\.isOn = true/);
    assert.match(code, /\.alpha = 0\.65f/);
    assert.match(code, /\.interactable = false/);
    assert.match(code, /Dropdown\.AddOptions\(new System\.Collections\.Generic\.List<string> \{ "First", "Second" \}\)/);
    assert.match(code, /\.minValue = -2f/);
    assert.match(code, /\.maxValue = 1f/);
    assert.match(code, /\.padding = new RectOffset\(Mathf\.RoundToInt\(12f\), Mathf\.RoundToInt\(18f\), Mathf\.RoundToInt\(6f\), Mathf\.RoundToInt\(9f\)\)/);
    assert.match(code, /\.childAlignment = TextAnchor\.LowerRight/);
    assert.match(code, /\.childScaleWidth = true/);
    assert.match(code, /\.reverseArrangement = true/);
    assert.match(code, /element8LayoutGroup\.padding = new RectOffset\(Mathf\.RoundToInt\(3f\), Mathf\.RoundToInt\(4f\), Mathf\.RoundToInt\(5f\), Mathf\.RoundToInt\(6f\)\)/);
    assert.match(code, /element8LayoutGroup\.childAlignment = TextAnchor\.MiddleCenter/);
    assert.doesNotMatch(code, /^\s*Debug\.Log\(1\);/m);
  });

  it("retains unhandled Unity component settings and styles in generated source comments", () => {
    const tree = normalizeUiTree({ type: "UXML", children: [{
      type: "VendorControl", className: "custom-theme", style: "margin: 12px;",
      attributes: { vendorMode: "line one\nline two\u0085Debug.Log(1);", nativeFlag: "true" }, children: [],
    }] });
    for (const target of ["ugui", "imgui"] as const) {
      const code = generateUiCode(target, tree, "Metadata");
      assert.match(code, /Original unhandled attributes, classes and inline styles are retained/);
      assert.match(code, /GregUI source metadata \(not applied unless mapped below\): \{"attributes":\{"vendorMode":"line one\\nline two\\u0085Debug\.Log\(1\);","nativeFlag":"true"\},"className":"custom-theme","inlineStyle":"margin: 12px;"\}/);
      assert.equal(code.includes("line one\nline two"), false);
      assert.equal(code.includes("\u0085"), false);
      assert.doesNotMatch(code, /^\s*Debug\.Log\(1\);/m);
    }
    const structural = normalizeUiTree({
      type: "UXML", attributes: { rootOption: "root-value" }, children: [
        { type: "TemplateContainer", attributes: { wrapperFlag: "true" }, children: [
          { type: "Style", attributes: { source: "theme.uss" }, children: [] },
        ] },
      ],
    });
    for (const target of ["ugui", "imgui"] as const) {
      const code = generateUiCode(target, structural, "StructuralMetadata");
      assert.match(code, /GregUI source metadata[^\n]*rootOption/);
      assert.match(code, /GregUI source metadata[^\n]*wrapperFlag/);
      assert.match(code, /GregUI source metadata[^\n]*theme\.uss/);
    }
  });

  it("attaches uGUI component stacks to their GameObject and leaves unmapped properties inert", () => {
    const tree = normalizeUiTree({ type: "UXML", children: [{
      type: "Button", name: "confirm", text: "Confirm",
      components: [
        { type: "UnityEngine.UI.Outline", attributes: { effectDistanceX: "2", note: "safe\u2028Debug.Log(1);" } },
        { type: "CanvasGroup", attributes: { alpha: "0.6", interactable: "false", customMode: "retained" } },
      ], children: [],
    }] });
    const generated = generateUiCode("ugui", tree, "ComponentStack");
    assert.match(generated, /element1\.gameObject\.AddComponent<global::UnityEngine\.UI\.Outline>\(\)/);
    assert.match(generated, /element1Component2\.alpha = 0\.6f/);
    assert.match(generated, /element1Component2\.interactable = false/);
    assert.match(generated, /customMode/);
    assert.doesNotMatch(generated, /element1Component2\.customMode/);
    assert.equal(generated.includes("note: \"safe\u2028Debug.Log(1);\""), false);
    assert.equal(generated.includes("\u2028"), false);
    assert.doesNotMatch(generated, /(?<![\\.])Debug\.Log\(1\);\n/);
    assert.throws(() => generateUiCode("imgui", tree, "ComponentStack"), /only supported for uGUI/);
  });

  it("keeps custom qualified types generic, emits integer grid constraints and rejects duplicate Graphics", () => {
    const grid = normalizeUiTree({ type: "UXML", children: [{
      type: "Panel", components: [{ type: "GridLayoutGroup", attributes: { cellWidth: "77", cellHeight: "55", spacingX: "2", spacingY: "4", constraintCount: "3", constraint: "FixedColumnCount" } }], children: [],
    }] });
    const gridCode = generateUiCode("ugui", grid, "GridStack");
    assert.match(gridCode, /\.cellSize = new Vector2\(77f, 55f\)/);
    assert.match(gridCode, /\.spacing = new Vector2\(2f, 4f\)/);
    assert.match(gridCode, /constraintCount = Mathf\.RoundToInt\(3f\)/);
    assert.match(gridCode, /constraint = GridLayoutGroup\.Constraint\.FixedColumnCount/);

    const custom = normalizeUiTree({ type: "UXML", children: [{
      type: "Panel", components: [{ type: "Vendor.Image", attributes: { raycastTarget: "true" } }], children: [],
    }] });
    const customCode = generateUiCode("ugui", custom, "CustomType");
    assert.match(customCode, /AddComponent<Vendor\.Image>\(\)/);
    assert.doesNotMatch(customCode, /element1Component1\.raycastTarget/);
    const nestedNamespace = normalizeUiTree({ type: "UXML", children: [{
      type: "Panel", components: [{ type: "UnityEngine.UI.Custom.Image", attributes: { raycastTarget: "true" } }], children: [],
    }] });
    const nestedCode = generateUiCode("ugui", nestedNamespace, "NestedNamespace");
    assert.match(nestedCode, /AddComponent<UnityEngine\.UI\.Custom\.Image>\(\)/);
    assert.doesNotMatch(nestedCode, /element1Component1\.raycastTarget/);

    const conflict = normalizeUiTree({ type: "UXML", children: [{
      type: "Button", components: [{ type: "UnityEngine.UI.Text", attributes: {} }], children: [],
    }] });
    assert.throws(() => generateUiCode("ugui", conflict, "GraphicConflict"), /more than one Graphic/);
  });

  it("exports uGUI image, masking, graphic effect and raycaster component settings", () => {
    const layout = normalizeUiTree({ type: "UXML", children: [{ type: "Panel", children: [
      { type: "Icon", components: [{ type: "Image", attributes: { spriteResource: "UI/Icons/Gear", type: "Filled", fillMethod: "Radial360", fillAmount: "0.75", fillOrigin: "2", fillClockwise: "false", pixelsPerUnitMultiplier: "2" } }], children: [] },
      { type: "Texture", components: [{ type: "RawImage", attributes: { textureResource: "UI/Textures/Noise", color: "#AABBCCFF" } }], children: [] },
      { type: "Card", components: [{ type: "Outline", attributes: { effectColor: "#112233FF", effectDistanceX: "2.5", effectDistanceY: "-1.5", useGraphicAlpha: "false" } }], children: [] },
      { type: "Clipped", components: [{ type: "Mask", attributes: { showMaskGraphic: "false" } }], children: [] },
      { type: "CanvasRoot", components: [{ type: "GraphicRaycaster", attributes: { ignoreReversedGraphics: "false", blockingObjects: "ThreeD", blockingMask: "5" } }], children: [] },
    ] }] });
    const code = generateUiCode("ugui", layout, "ComponentSettings");
    assert.match(code, /Resources\.Load<Sprite>\("UI\/Icons\/Gear"\)/);
    assert.match(code, /\.type = Image\.Type\.Filled/);
    assert.match(code, /\.fillMethod = Image\.FillMethod\.Radial360/);
    assert.match(code, /\.fillAmount = 0\.75f/);
    assert.match(code, /Resources\.Load<Texture>\("UI\/Textures\/Noise"\)/);
    assert.match(code, /\.effectDistance = new Vector2\(2\.5f, -1\.5f\)/);
    assert.match(code, /\.effectColor =/);
    assert.match(code, /\.showMaskGraphic = false/);
    assert.match(code, /\.blockingObjects = GraphicRaycaster\.BlockingObjects\.ThreeD/);
    assert.match(code, /\.blockingMask = 5;/);
    assert.doesNotMatch(code, /alphaHitTestMinimumThreshold/);
    const horizontalFill = normalizeUiTree({ type: "UXML", children: [{ type: "Panel", components: [{ type: "Image", attributes: { type: "Filled", fillMethod: "Horizontal", fillOrigin: "3" } }], children: [] }] });
    assert.match(generateUiCode("ugui", horizontalFill, "FillOrigin"), /\.fillOrigin = Mathf\.RoundToInt\(0f\)/);
    const builder = readFileSync("media/ui-builder.js", "utf8");
    assert.match(builder, /function componentChoiceOptions\(component, attribute\)/);
    assert.match(builder, /attribute === 'fillOrigin'/);
    const unreadableSprite = normalizeUiTree({ type: "UXML", children: [{ type: "Image", attributes: { spriteResource: "UI/Icons/Compressed", alphaHitTestMinimumThreshold: "0.25" }, children: [] }] });
    const unreadableCode = generateUiCode("ugui", unreadableSprite, "UnreadableSprite");
    assert.match(unreadableCode, /catch \(System\.InvalidOperationException\)/);
    assert.match(unreadableCode, /Image alpha hit testing needs a readable, non-Crunch sprite texture/);
    const canvasRaycaster = normalizeUiTree({ type: "UXML", children: [{ type: "Canvas", components: [
      { type: "CanvasScaler", attributes: {} },
      { type: "GraphicRaycaster", attributes: { ignoreReversedGraphics: "false", blockingObjects: "TwoD", blockingMask: "2147483647" } },
    ], children: [] }] });
    const canvasCode = generateUiCode("ugui", canvasRaycaster, "CanvasRaycaster");
    assert.match(canvasCode, /var element1Raycaster = element1\.gameObject\.AddComponent<GraphicRaycaster>\(\)/);
    assert.match(canvasCode, /element1Raycaster\.ignoreReversedGraphics = false/);
    assert.match(canvasCode, /element1Raycaster\.blockingMask = 2147483647;/);
    const masks = normalizeUiTree({ type: "UXML", children: [{ type: "RectMask2D", attributes: { paddingLeft: "1", paddingBottom: "2", paddingRight: "3", paddingTop: "4", softnessX: "5", softnessY: "6" }, children: [] }] });
    const maskCode = generateUiCode("ugui", masks, "RectMask");
    assert.match(maskCode, /element1Component\.padding = new Vector4\(1f, 2f, 3f, 4f\)/);
    assert.match(maskCode, /element1Component\.softness = new Vector2Int\(Mathf\.RoundToInt\(5f\), Mathf\.RoundToInt\(6f\)\)/);
  });

  it("keeps ordinary UXML attributes inert and emits component-specific font size types", () => {
    const uxmlAttribute = normalizeUiTree({ type: "VisualElement", attributes: { "data-gregui-components": "ordinary-uXML-value" }, children: [] });
    const uxmlExport = generateUiCode("ugui", uxmlAttribute, "UxmlAttribute");
    assert.match(uxmlExport, /data-gregui-components.*ordinary-uXML-value/);
    assert.doesNotMatch(uxmlExport, /AddComponent<.*ordinary-uXML-value/);

    const textComponents = normalizeUiTree({ type: "UXML", children: [{
      type: "Panel", children: [
        { type: "CustomText", components: [{ type: "UnityEngine.UI.Text", attributes: { fontSize: "14" } }], children: [] },
        { type: "CustomTmp", components: [{ type: "TMPro.TextMeshProUGUI", attributes: { fontSize: "14" } }], children: [] },
      ],
    }] });
    const code = generateUiCode("ugui", textComponents, "TextTypes");
    assert.match(code, /UnityEngine\.UI\.Text>\(\);[\s\S]*?fontSize = Mathf\.RoundToInt\(14f\)/);
    assert.match(code, /TMPro\.TextMeshProUGUI>\(\);[\s\S]*?fontSize = 14f/);
  });

  it("rejects conflicting LayoutGroup types on one generated GameObject", () => {
    const horizontal = normalizeUiTree({ type: "UXML", children: [{
      type: "VisualElement", style: "flex-direction: row;", components: [{ type: "HorizontalLayoutGroup", attributes: { childAlignment: "LowerRight" } }], children: [],
    }] });
    const horizontalCode = generateUiCode("ugui", horizontal, "HorizontalOverride");
    assert.match(horizontalCode, /element1\.gameObject\.AddComponent<HorizontalLayoutGroup>/);
    assert.doesNotMatch(horizontalCode, /element1\.gameObject\.AddComponent<VerticalLayoutGroup>/);
    assert.match(horizontalCode, /TextAnchor\.LowerRight/);
    const tree = normalizeUiTree({ type: "UXML", children: [{
      type: "Container", components: [
        { type: "HorizontalLayoutGroup", attributes: {} },
        { type: "VerticalLayoutGroup", attributes: {} },
      ], children: [],
    }] });
    assert.throws(() => generateUiCode("ugui", tree, "Conflict"), /cannot have both HorizontalLayoutGroup and VerticalLayoutGroup/);
  });

  it("rejects an unknown target", () => {
    assert.throws(() => generateUiCode("other" as never, tree, "Screen"));
  });
});


it("bakes the effective uGUI Resources and leaves credentials blank in the bundle source", () => {
  const format = "gregui-layout-v1";
  const code = generatePortablePrefab(JSON.stringify({ format, system: "ugui", nodes: [
    { type: "Image", attributes: { spriteResource: "Old" }, components: [
      { type: "UnityEngine.UI.Image", attributes: { spriteResource: "Icons/Live", preserveAspect: "true" } },
    ], children: [] },
    { type: "InputField", attributes: { contentType: "Pin" }, value: "private-fixture-pin", children: [] },
  ] }));
  assert.match(code, /public static void BuildPortablePrefab/);
  assert.match(code, /BakePrefabAsset\("Assets\/GregUiPortable\.prefab"\)/);
  assert.match(code, /Resources.Load<Sprite>\("Icons\/Live"\) == null/);
  assert.match(code, /preserveAspect = true/);
  assert.doesNotMatch(code, /Resources.Load<Sprite>\("Old"\)/);
  assert.match(code, /SetTextWithoutNotify\(""\)/);
  assert.doesNotMatch(code, /private-fixture-pin/);
  assert.throws(() => generatePortablePrefab(JSON.stringify({ format, system: "imgui", nodes: [] })), /non-empty GregUI uGUI/);
  assert.throws(() => generatePortablePrefab(JSON.stringify({ format, system: "ugui", nodes: [
    { type: "Rect", components: [{ type: "ThirdParty.Behaviour" }], children: [] },
  ] })), /does not support the ThirdParty\.Behaviour/);
});

it("opts into visual word wrapping for fixed Data Center text areas only", () => {
  const tree = normalizeUiTree({ type: "Layout", children: [
    { type: "GUIArea", children: [
      { type: "GUITextArea", value: "Alpha beta", attributes: { guiWordWrap: "true" }, children: [] },
      { type: "GUITextArea", value: "Gamma delta", attributes: { guiWordWrap: "false" }, children: [] },
      { type: "GUITextField", value: "Single line", attributes: { guiWordWrap: "true" }, children: [] },
    ] },
  ] });
  const output = generateUiCode("imgui-game", tree, "Wrap");
  assert.ok(output.includes('new TextEntry("Alpha beta", 256, TextMode.Multiline, true)'));
  assert.ok(output.includes('new TextEntry("Gamma delta", 256, TextMode.Multiline)'));
  assert.ok(output.includes('new TextEntry("Single line", 256)'));
  assert.ok(output.includes("entry.Wrap ? WrappedTextEnd(entry, start, hardEnd) : hardEnd"));
  assert.ok(output.includes("MoveCaret(entry, keyboard.homeKey.wasPressedThisFrame ? bounds.Start : bounds.End, extend, row)"));
  assert.ok(output.includes("Mathf.Clamp(caretX - offsetX, 0f, area.width - cursorWidth)"));
});

it("exports layout constraints, fits and component state for uGUI objects", () => {
  const parts = [
    { type: "GridLayoutGroup", attributes: { cellWidth: "60", spacingY: "4", constraint: "FixedColumnCount", constraintCount: "3" } },
    { type: "LayoutElement", attributes: { minWidth: "10", ignoreLayout: "true" } },
    { type: "ContentSizeFitter", attributes: { verticalFit: "PreferredSize", horizontalFit: "MinSize" } },
    { type: "AspectRatioFitter", attributes: { aspectMode: "FitInParent", aspectRatio: "2" } },
    { type: "Slider", attributes: { minValue: "-5", maxValue: "30" } },
    { type: "Toggle", attributes: { isOn: "true" } },
    { type: "Canvas", attributes: { pixelPerfect: "true" } },
    { type: "RectMask2D", attributes: { softnessX: "4" } },
    { type: "RectTransform", attributes: {} },
  ];
  const tree = normalizeUiTree({ type: "Layout", children: parts.map(component => ({
    type: "Rect", components: [component], children: [],
  })) });
  const code = generateUiCode("ugui", tree, "Settings");
  for (const fragment of ["FixedColumnCount", "ignoreLayout = true", "FitMode.PreferredSize",
    "FitInParent", "minValue = -5f", "isOn = true", "pixelPerfect = true", "RectMask2D"]) {
    assert.ok(code.includes(fragment), fragment);
  }
  const flow = normalizeUiTree({ type: "Layout", children: [
    { type: "Slider", attributes: { minValue: "-1", maxValue: "10" }, children: [] },
    { type: "Image", text: "Logo", children: [] },
  ] });
  const gui = generateUiCode("imgui", flow, "Menu");
  assert.match(gui, /GUILayout.HorizontalSlider/);
  assert.match(gui, /GUILayout.Box/);
});

const { test } = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { JSDOM } = require("jsdom");
const read = (file) => readFileSync(file, "utf8");
function builder(t) {
  const page = read("src/extension.ts")
    .split("panel.webview.html = `")[1]
    .split("`;")[0];
  const dom = new JSDOM(page, {
    runScripts: "outside-only",
    pretendToBeVisual: true,
  });
  t.after(() => dom.window.close());
  const { window: w } = dom;
  const messages = [],
    errors = [];
  w.addEventListener("error", (event) => errors.push(event.error));
  t.after(() => assert.deepEqual(errors, []));
  let state;
  w.acquireVsCodeApi = () => ({
    postMessage: (m) => messages.push(m),
    getState: () => state,
    setState: (v) => (state = v),
  });
  for (const name of ["fields", "preview", "styles", "builder"]) {
    const filename = path.resolve("media/ui-" + name + ".js");
    vm.runInContext(read(filename), dom.getInternalVMContext(), { filename });
  }
  const receive = (data) =>
    w.dispatchEvent(new w.MessageEvent("message", { data }));
  const q = (selector) => w.document.querySelector(selector);
  return { w, q, messages, receive };
}

test("Builder loads and edits UXML, IMGUI and uGUI and recovers after save conflicts", (t) => {
  const { w, q, messages, receive } = builder(t);
  assert.equal(messages[0].type, "ready");
  receive({ type: "document", format: "other" });
  assert.match(q("#status").textContent, /Unsupported/);
  for (const system of ["uxml", "ugui", "imgui"]) {
    const format = system === "uxml" ? "uxml" : "portable";
    const text =
      format === "uxml"
        ? read("templates/gregui-runtime/MainMenu.uxml")
        : JSON.stringify({
            format: "gregui-layout-v1",
            system,
            nodes: [
              {
                type: system === "ugui" ? "Panel" : "VerticalGroup",
                name: "root",
                children: [],
              },
            ],
          });
    receive({ type: "document", version: 42, format, text, name: system });
    assert.match(q("#status").textContent, /Ready/);
    assert(q("#tree").childElementCount > 0);
    q("#preview-viewport").value = "compact";
    q("#preview-viewport").onchange();
    q("#preview-mode").onchange();
    q("#code").click();
    assert(!q("#source").hidden);
    q("#xml").value = "{";
    q("#apply").click();
    assert(!q("#source").hidden);
    q("#xml").value = text;
    q("#apply").click();
    for (const button of [
      ...w.document.querySelectorAll("#palette [data-tag]"),
    ]) {
      if (button.disabled) continue;
      button.click();
      q("#undo").click();
      q("#redo").click();
      q("#undo").click();
    }
    q("#save").click();
    assert.equal(messages.at(-1).type, "save");
    receive({ type: "saved", ok: true, version: 43 });
    assert.equal(q("#status").textContent, "Layout saved");
  }
  for (const fields of [
    { busy: true },
    { oversized: true },
    { diskSaveFailed: true, retryable: true },
    { diskSaveFailed: true },
    { ok: true, reopenSavedFile: true },
    {},
    { conflict: true },
  ])
    receive({ type: "saved", ...fields });
  assert(q("#save").disabled);
});

test("preview renders control families, masks passwords and rejects active SVG content", (t) => {
  const { w } = builder(t);
  const api = w.GregUiPreview,
    fields = w.GregUiFields.create(w.document, () => false);
  for (const type of "GUIHorizontalScrollbar GUIVerticalScrollbar GUIHorizontalSlider GUIVerticalSlider GUIBox GUIWindow GUILabel TextMeshProUGUI Label Button Toggle RadioButton TextField PasswordField TextArea Toolbar SelectionGrid Dropdown DropdownField ComboBox PopupField EnumField IntegerField FloatField HorizontalSlider VerticalSlider HorizontalScrollbar VerticalScrollbar Slider Scroller Scrollbar MinMaxSlider ProgressBar HelpBox Image RawImage TreeView Instance Unknown".split(
    " ",
  )) {
    for (const [portable, ugui] of [
      [true, true],
      [true, false],
      [false, false],
    ]) {
      const el = w.document.createElementNS("UnityEngine.UIElements", type);
      el.setAttribute("value", "secret");
      el.setAttribute("choices", "one,two,three");
      el.setAttribute("minValue", "1");
      const control = api.createControl(
        w.document,
        el,
        fields.isTrueAttribute,
        "",
        portable,
        { remainingChoices: portable ? 2 : 10 },
        ugui,
      );
      assert(control.classList.contains("preview-control"));
      if (type === "PasswordField")
        assert(!control.outerHTML.includes("secret"));
    }
  }
  const svg = (body) =>
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 42 42">' +
    body +
    "</svg>";
  assert.match(
    api.svgPreviewData(
      svg(
        '<path fill="#fff" stroke-width="1" stroke-linecap="round" stroke-linejoin="bevel" fill-rule="evenodd" d="M0 0 L1 1"/>',
      ),
    ),
    /^data:image/,
  );
  for (const bad of [
    "<x/>",
    "<!DOCTYPE svg>",
    svg("<script/>"),
    svg('<rect onclick="x"/>'),
    svg("<g>text</g>"),
    svg('<path d="bad"/>'),
  ])
    assert.equal(api.svgPreviewData(bad), null);
  const axis = {
    parent: 200,
    size: 40,
    minimum: 12,
    maximum: 60,
    start: "10%",
    end: "20px",
    dimension: "40px",
    offset: 15,
    startName: "left",
    endName: "right",
    sizeName: "width",
  };
  assert.equal(
    api.toolkitGeometryDelta([axis, axis], 10, 0, false).get("left"),
    "15%",
  );
  assert.equal(
    api.toolkitGeometryDelta([axis, axis], 100, 0, true).get("width"),
    "60px",
  );
  const anchored = { ...axis, start: "auto", dimension: "auto" };
  assert.equal(
    api.toolkitGeometryDelta([anchored, axis], 5, 0, true).get("right"),
    "15px",
  );
  let result;
  for (const kind of [
    "checkbox",
    "portable-checkbox",
    "portable-exact-checkbox",
    "password",
    "number",
    "textarea",
    "text",
  ]) {
    const input = fields.field(
      "name",
      null,
      (v) => (result = v),
      kind,
    ).lastChild;
    input.value = "2";
    input.checked = true;
    input.onchange();
    assert.equal(result, kind.includes("checkbox") ? "true" : "2");
  }
  for (const value of ["A", "other", null]) {
    const select = fields.choiceField("choice", value, (v) => (result = v), [
      "A",
      "B",
    ]).lastChild;
    select.value = "B";
    select.onchange();
    assert.equal(result, "B");
  }
});

test("reject truncated PNG data before displaying preview assets", () => {
  const png = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
    "base64",
  );
  const { isBoundedPng } = require("../out/src/boundedPng");
  assert(isBoundedPng(png, 1, 1));
  assert.equal(isBoundedPng(png.subarray(0, -12), 1, 1), false);
});

test("Builder handles linked USS, templates, artwork, exports and stale replies", (t) => {
  const { w, q, messages, receive } = builder(t);
  const send = (selector, type, fields = {}) => {
    const before = messages.length;
    q(selector).onclick();
    assert(messages.length > before, selector);
    receive({ ...messages.at(-1), type, ...fields });
  };
  const text =
    '<ui:UXML xmlns:ui="UnityEngine.UIElements"><Style src="Panel.uss"/><ui:Template name="Card" src="Card.uxml"/><ui:VisualElement name="root"><ui:Instance template="Card"/><ui:Image source="icon.png"/></ui:VisualElement></ui:UXML>';
  receive({
    type: "document",
    text,
    format: "uxml",
    runtimeScreen: true,
    version: 1,
    name: "MainMenu.uxml",
  });
  const png = "data:image/png;base64,AAAA";
  const asset = { source: "icon.png", data: png };
  const styles = {
    stylesheets: [{ text: "#root { color: red; }", imports: [], assets: [] }],
    assets: [],
  };
  const file = { links: [], styles: [], assets: [] };
  for (const body of [
    { error: "unavailable" },
    { files: [] },
    {
      ...styles,
      files: [
        { ...file, text: "", links: [{ source: "Card.uxml", index: 1 }] },
        {
          ...file,
          text: '<ui:UXML xmlns:ui="UnityEngine.UIElements"><ui:Label text="Card"/></ui:UXML>',
        },
      ],
    },
  ])
    send("#preview-templates", "templatePreview", body);
  for (const body of [
    { busy: true },
    { eligible: false },
    { eligible: true, images: [asset] },
  ])
    send("#preview-images", "previewImages", body);
  for (const body of [
    { error: "read failed" },
    { cancelled: true },
    { images: [{ name: "start-logo.png", data: png }] },
  ])
    send("#preview-theme-artwork", "themeArtworkPreview", body);
  assert.equal(messages.at(-1).type, "previewLinkedStyles");
  receive({
    ...messages.at(-1),
    type: "linkedStylesPreview",
    error: "missing",
  });
  for (const body of [
    {},
    {
      ...styles,
      uris: ["file:///Panel.uss"],
      roots: [{ source: "Panel.uss", index: 0 }],
    },
  ])
    send("#preview-linked-stack", "linkedStylesPreview", body);
  q("#clear-linked-stack").click();
  send("#validateGregCore", "gregCoreValidation", { issues: ["Missing root"] });
  assert.match(q("#status").textContent, /Missing root|issue/i);
  send("#validateGregCore", "gregCoreValidation", { issues: [] });
  for (const selector of ["#exportUgui", "#exportImgui", "#exportImguiGame"]) {
    q(selector).click();
    assert.equal(messages.at(-1).type, "exportCode");
    receive({ type: "exported", target: messages.at(-1).target });
  }
  receive({ type: "exportError", message: "failed" });
  assert.equal(q("#status").textContent, "failed");
  q("#styles").click();
  receive({ type: "styleCancelled" });
  q("#chooseStyle").click();
  receive({ type: "styleError", message: "missing" });
  const style = {
    type: "styleDocument",
    generation: 1,
    name: "Panel.uss",
    uri: "file:///Panel.uss",
    version: 1,
    text: ".class{}",
  };
  receive(style);
  for (const status of [
    { ok: true, version: 2 },
    { busy: true },
    { oversized: true },
    { diskSaveFailed: true },
    { conflict: true },
  ]) {
    q("#uss").value = "#root { color: blue; }";
    q("#uss").dispatchEvent(new w.Event("input"));
    q("#saveStyle").click();
    receive({ type: "styleSaved", generation: 1, ...status });
  }
  q("#closeStyle").click();
  receive({ type: "error", message: "problem" });
  assert.equal(q("#status").textContent, "problem");
});

test("hierarchy, inspector, presets and component edits round-trip via source", (t) => {
  const { w, q, receive, messages } = builder(t);
  for (const system of ["ugui", "imgui", "uxml"]) {
    const uxml = system === "uxml";
    const text = uxml
      ? '<ui:UXML xmlns:ui="UnityEngine.UIElements"><ui:VisualElement name="root"/></ui:UXML>'
      : JSON.stringify({
          format: "gregui-layout-v1",
          system,
          nodes: [
            {
              type: system === "ugui" ? "Panel" : "GUIArea",
              name: "root",
              children: [],
            },
          ],
        });
    receive({
      type: "document",
      version: 1,
      text,
      format: uxml ? "uxml" : "portable",
    });
    const search = q("#paletteSearch");
    search.value = "label";
    search.dispatchEvent(new w.Event("input"));
    for (const category of w.document.querySelectorAll(
      "#palette [aria-label='Block categories'] button",
    ))
      category.click();
    for (const recipe of w.document.querySelectorAll(
      ".palette-results button:not([data-tag])",
    )) {
      recipe.click();
      q("#undo").click();
    }
    for (const block of w.document.querySelectorAll("#palette [data-tag]")) {
      if (system === "imgui" && !block.dataset.tag.startsWith("GUI")) continue;
      if (
        uxml &&
        !["VisualElement", "Button", "Label", "TextField", "Image"].includes(
          block.dataset.tag,
        )
      )
        continue;
      block.click();
      for (const input of w.document.querySelectorAll(
        "#properties input,#properties select,#properties textarea",
      )) {
        if (input.onchange && !input.disabled) input.onchange();
      }
      q("#undo").click();
    }
    if (system === "ugui") {
      for (const choice of [
        "Image",
        "Button",
        "Text",
        "ScrollRect",
        "Slider",
        "InputField",
      ]) {
        const select = q(".component-add-row select");
        const item = [...select.options].find(
          (o) => o.value.split(".").at(-1) === choice,
        );
        assert(item, choice);
        select.value = item.value;
        q(".component-add-row button").click();
      }
    }
    q("#custom").click();
    for (const label of [
      "Duplicate",
      "↑ Move up",
      "↓ Move down",
      "Nest",
      "Unnest",
      "Remove",
    ]) {
      const button = [
        ...w.document.querySelectorAll(".tree-actions button"),
      ].find((b) => b.textContent === label);
      button.click();
    }
    q("#code").click();
    assert(q("#xml").value.length > 0);
    q("#code").click();
    q("#exportUgui").click();
    assert(messages.at(-1).layout);
  }
});

test("drag, cancel, resize, keyboard and palette gestures edit the selected layout", (t) => {
  const { w, q, messages, receive } = builder(t);
  // jsdom provides the events, but has no layout engine. Fix the viewport and
  // element bounds so a drag has a known coordinate system.
  Object.defineProperties(w.HTMLElement.prototype, {
    offsetParent: {
      get() {
        return this.parentElement;
      },
    },
    clientWidth: {
      get() {
        return 800;
      },
    },
    clientHeight: {
      get() {
        return 600;
      },
    },
    getBoundingClientRect: {
      value() {
        return new w.DOMRect(10, 20, 180, 60);
      },
    },
  });
  const pointer = (type, x, buttons) =>
    new w.PointerEvent(type, {
      bubbles: true,
      pointerId: 4,
      isPrimary: true,
      clientX: x,
      clientY: x,
      buttons,
      button: 0,
    });
  for (const system of ["ugui", "imgui", "uxml"]) {
    const uxml = system === "uxml";
    const text = uxml
      ? '<ui:UXML xmlns:ui="UnityEngine.UIElements"><ui:VisualElement name="root"><ui:Button name="target" style="position: absolute; left: 10px; top: 20px; width: 180px; height: 60px;"/></ui:VisualElement></ui:UXML>'
      : JSON.stringify({
          format: "gregui-layout-v1",
          system,
          nodes: [
            {
              type: system === "ugui" ? "Panel" : "GUIArea",
              name: "root",
              children: [
                {
                  type: system === "ugui" ? "Button" : "GUIButton",
                  name: "target",
                  children: [],
                },
              ],
            },
          ],
        });
    receive({
      type: "document",
      text,
      format: uxml ? "uxml" : "portable",
      version: 1,
    });
    const box = () =>
      [...w.document.querySelectorAll(".preview-block")].find((el) =>
        el.title.includes("target"),
      );
    assert(box(), system);
    box().click();
    const source = () => {
      q("#exportUgui").click();
      return JSON.stringify(messages.at(-1).layout);
    };
    const original = source();
    for (const [resize, cancel] of [
      [false, true],
      [false, false],
      [true, false],
    ]) {
      const target = resize
        ? box().querySelector(".rect-resize-handle")
        : box();
      assert(target, system);
      target.dispatchEvent(pointer("pointerdown", 20, 1));
      w.dispatchEvent(pointer("pointermove", 21, 1));
      w.dispatchEvent(pointer("pointermove", 38, 1));
      w.dispatchEvent(pointer(cancel ? "pointercancel" : "pointerup", 38, 0));
      if (cancel) assert.equal(source(), original);
    }
    assert.notEqual(source(), original, system);
    for (const key of ["ArrowRight", "ArrowDown", "ArrowLeft", "ArrowUp"]) {
      box()
        .querySelector(".rect-resize-handle")
        .dispatchEvent(
          new w.KeyboardEvent("keydown", {
            key,
            bubbles: true,
            shiftKey: true,
          }),
        );
    }
    box().dispatchEvent(
      new w.KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
    );
    const drag = {
      dataTransfer: { setData() {} },
      clientY: 45,
      preventDefault() {},
      stopPropagation() {},
      relatedTarget: null,
    };
    const rows = () => [...w.document.querySelectorAll("#tree button")];
    const palette = q(
      '#palette [data-tag="' +
        (system === "imgui" ? "GUIButton" : "Button") +
        '"]',
    );
    for (const dest of [
      rows().find((el) => el.title.includes("root")),
      box(),
    ]) {
      palette.ondragstart(drag);
      dest.ondragover(drag);
      dest.ondragleave(drag);
      dest.ondrop(drag);
      palette.ondragend();
    }
    const moving = rows().at(-1),
      to = rows().at(-2);
    moving.ondragstart(drag);
    to.ondragover(drag);
    to.ondrop(drag);
    moving.ondragend();
  }
});

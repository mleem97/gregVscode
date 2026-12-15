import { it } from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import { chooseUguiImage, linkedUssReferences, readLinkedLayoutStyles, readLinkedTemplates, readPreviewImage, readThemeArtworkPreview, readUguiPreviewImage, resolveLinkedStylesheet } from "../src/uiPreviewImages.js";

async function readPreviewPng(root: string, layout: string, source: string): Promise<string | undefined> {
  const image = await readPreviewImage(root, layout, source);
  return image && "data" in image ? image.data : undefined;
}

const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jf6sAAAAASUVORK5CYII=", "base64");

it("authorizes only actual root Style links in the layout source", () => {
  assert.deepEqual([...linkedUssReferences(`<?xml version="1.0"?>
    <ui:UXML xmlns:ui="UnityEngine.UIElements">
      <!-- <Style src="comment.uss"/> -->
      <Style src="Theme.uss"/>
      <Style title="src='in-attribute.uss'"/>
      <Style src='A&amp;B.uss'></Style>
      <ui:Style src="Unicode&#46;uss"/>
      <vendor:Style xmlns:vendor="Example.Vendor" src="vendor.uss"/>
      <ui:Style xmlns:ui="Example.Vendor" src="rebound.uss"/>
      <Style xmlns="Example.Vendor" src="default.uss"/>
      <ui:VisualElement><![CDATA[<Style src="cdata.uss"/>]]><Style src="nested.uss"/></ui:VisualElement>
    </ui:UXML>`)], ["Theme.uss", "A&B.uss", "Unicode.uss"]);
  assert.equal(linkedUssReferences('<!DOCTYPE UXML><UXML><Style src="bad.uss"/></UXML>').size, 0);
  assert.deepEqual([...linkedUssReferences('<UXML><Style src="Game\tUI.uss"/></UXML>')], ["Game UI.uss"]);
  assert.equal(linkedUssReferences('text<UXML><Style src="declared.uss"/></UXML>').size, 0);
  assert.equal(linkedUssReferences('<UXML><Style src="declared.uss"/><Label>malformed &raw;</Label></UXML>').size, 0);
  assert.equal(linkedUssReferences('<UXML><Style\u00a0src="declared.uss"/></UXML>').size, 0);
  assert.equal(linkedUssReferences('<UXML><?xml version="1.0"?><Style src="declared.uss"/></UXML>').size, 0);
  assert.equal(linkedUssReferences('<UXML xmlns:a="urn:x" xmlns:b="urn:x" a:x="1" b:x="2"><Style src="declared.uss"/></UXML>').size, 0);
  assert.equal(linkedUssReferences('<UXML><Style src="declared.uss"/><Label text="' + 'x'.repeat(16_385) + '"/></UXML>').size, 0);
  assert.equal(linkedUssReferences('<UXML bad:attr="1"><Style src="declared.uss"/></UXML>').size, 0);
  assert.equal(linkedUssReferences('<UXML><Style src="first.uss" src="second.uss"/></UXML>').size, 0);
});

it("reads bounded PNGs from layout, project and local package paths", async () => {
  const work = await fs.mkdtemp(path.join(os.tmpdir(), "greg-png-"));
  try {
    const root = path.join(work, "workspace");
    const project = path.join(root, "Game");
    const layout = path.join(project, "Assets", "Menus", "Main.uxml");
    const art = path.join(project, "Assets", "Logo.png");
    await fs.mkdir(path.dirname(layout), { recursive: true });
    await fs.mkdir(path.join(project, "ProjectSettings"));
    await fs.writeFile(path.join(project, "ProjectSettings", "ProjectVersion.txt"), "m_EditorVersion: 6000.4.12f1");
    await fs.writeFile(layout, "<UXML/>");
    await fs.writeFile(art, png);
    const expected = `data:image/png;base64,${png.toString("base64")}`;
    assert.equal(await readPreviewPng(root, layout, "../Logo.png"), expected);
    assert.equal(await readPreviewPng(root, layout, "/Assets/Logo.png"), expected);
    const pkg = path.join(root, "com.gregframework.ui");
    await fs.mkdir(pkg);
    const packageLayout = path.join(pkg, "Main.uxml");
    await fs.writeFile(packageLayout, "<UXML/>");
    await fs.writeFile(path.join(pkg, "Logo.png"), png);
    assert.equal(await readPreviewPng(root, packageLayout, "/Packages/com.gregframework.ui/Logo.png"), expected);
    await fs.mkdir(path.join(project, "Packages"));
    await fs.writeFile(path.join(project, "Packages", "manifest.json"), JSON.stringify({
      dependencies: { "com.gregframework.ui": "file:../../com.gregframework.ui", "com.foreign.asset": "file:../../.." },
    }));
    assert.equal(await readPreviewPng(root, layout, "/Packages/com.gregframework.ui/Logo.png"), expected);
    const uss = path.join(pkg, "Theme.uss");
    await fs.writeFile(uss, ".button { color: white; }");
    assert.equal(await resolveLinkedStylesheet(root, layout, "/Packages/com.gregframework.ui/Theme.uss"), await fs.realpath(uss));
    assert.equal(await resolveLinkedStylesheet(root, packageLayout, "Theme.uss"), await fs.realpath(uss));
    assert.equal(await resolveLinkedStylesheet(root, layout, "https://example.invalid/Theme.uss"), undefined);
    const externalStyle = path.join(work, "External.uss");
    await fs.writeFile(externalStyle, ".button { color: red; }");
    assert.equal(await resolveLinkedStylesheet(root, layout, "/Packages/com.foreign.asset/External.uss"), undefined);
    await fs.writeFile(uss, "x".repeat(512_001));
    assert.equal(await resolveLinkedStylesheet(root, packageLayout, "Theme.uss"), undefined);
    const outside = path.join(work, "secret.png");
    await fs.writeFile(outside, png);
    assert.equal(await readPreviewPng(root, layout, "/Packages/com.foreign.asset/secret.png"), undefined);
    assert.equal(await readPreviewPng(root, layout, "../../../../secret.png"), undefined);
    assert.equal(await readPreviewPng(root, layout, "https://example.invalid/logo.png"), undefined);
    if (process.platform !== "win32") {
      const link = path.join(project, "Assets", "Linked.png");
      await fs.symlink(outside, link);
      assert.equal(await readPreviewPng(root, layout, "../Linked.png"), undefined);
    }
    const bad = Buffer.from(png);
    bad.writeUInt32BE(2049, 16);
    await fs.writeFile(art, bad);
    assert.equal(await readPreviewPng(root, layout, "../Logo.png"), undefined);
    await fs.writeFile(art, "<svg/>");
    assert.equal(await readPreviewPng(root, layout, "../Logo.png"), undefined);
    const icon = path.join(project, "Assets", "Icon.svg");
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M1 1L2 2"/></svg>';
    await fs.writeFile(icon, svg);
    assert.deepEqual(await readPreviewImage(root, layout, "../Icon.svg"), { svg });
  } finally {
    await fs.rm(work, { recursive: true, force: true });
  }
});

it("loads bounded linked stylesheet snapshots from the declared workspace", async () => {
  const work = await fs.mkdtemp(path.join(os.tmpdir(), "greg-uss-snapshot-"));
  try {
    const root = path.join(work, "project");
    await fs.mkdir(root);
    const layout = path.join(root, "Screen.uxml");
    const sheet = path.join(root, "Theme.uss");
    await fs.writeFile(layout, '<UXML><Style src="Theme.uss"/></UXML>');
    await fs.writeFile(sheet, "\uFEFFLabel { color: red; }");
    await fs.writeFile(path.join(work, "External.uss"), "Label { color: blue; }");
    const result = await readLinkedLayoutStyles(root, layout, ["Theme.uss", "../External.uss"], () => true);
    assert.deepEqual(result.stylesheetPaths, [await fs.realpath(sheet)]);
    assert.deepEqual(result.roots, [{ source: "Theme.uss", index: 0 }]);
    assert.equal(result.stylesheets[0]?.text, "Label { color: red; }");
  } finally {
    await fs.rm(work, { recursive: true, force: true });
  }
});

it("loads bounded, scoped UXML templates by declared links and reuses file identities for cycles", async () => {
  const sandbox = await fs.mkdtemp(path.join(os.tmpdir(), "greg-template-"));
  const root = path.join(sandbox, "root");
  const layout = path.join(root, "Assets", "Layout.uxml");
  const wrapper = path.join(root, "Assets", "Widgets", "Wrapper.uxml");
  const text = '<ui:UXML xmlns:ui="UnityEngine.UIElements"><ui:Template name="Card" src="project://database/Assets/Widgets/Wrapper.uxml?fileID=1&amp;guid=1234567890abcdef1234567890abcdef&amp;type=3#Wrapper"/>'
    + '<Template src="../../Outside.uxml"/><ui:VisualElement><ui:Template src="Hidden.uxml"/></ui:VisualElement>'
    + '<Template src="ExternalLink.uxml"/><other:Template xmlns:other="ThirdParty" src="Hidden.uxml"/></ui:UXML>';
  try {
    await fs.mkdir(path.dirname(wrapper), { recursive: true });
    await fs.mkdir(path.join(root, "ProjectSettings"));
    await fs.writeFile(path.join(root, "ProjectSettings", "ProjectVersion.txt"), "m_EditorVersion: 6000.4.12f1");
    await fs.writeFile(layout, text);
    await fs.writeFile(wrapper, '<UXML><Template name="Nested" src="Item.uxml"/><Template src="../Layout.uxml"/>'
      + '<Style src="Theme.uss"/><Style src="TooLarge.uss"/><VisualElement><Style src="Local.uss"/><Style src="../../../Outside.uss"/></VisualElement></UXML>');
    await fs.writeFile(path.join(path.dirname(wrapper), "Item.uxml"), '<UXML><Style src="Theme.uss"/><Label name="title"/></UXML>');
    await fs.writeFile(path.join(path.dirname(wrapper), "Theme.uss"), '.card { color: red; }');
    await fs.writeFile(path.join(path.dirname(wrapper), "TooLarge.uss"), ' '.repeat(256_001));
    await fs.writeFile(path.join(path.dirname(wrapper), "Local.uss"), '.card { color: blue; }');
    await fs.writeFile(path.join(sandbox, "Outside.uss"), '.card { color: yellow; }');
    await fs.writeFile(path.join(path.dirname(layout), "Hidden.uxml"), '<UXML><Label name="hidden"/></UXML>');
    await fs.writeFile(path.join(sandbox, "Outside.uxml"), '<UXML><Label name="outside"/></UXML>');
    if (process.platform !== "win32") await fs.symlink(path.join(sandbox, "Outside.uxml"), path.join(path.dirname(layout), "ExternalLink.uxml"));
    const result = await readLinkedTemplates(root, layout, text, () => true);
    assert.equal(result.files.length, 3);
    assert.equal(result.limited, true);
    assert.deepEqual(result.files[0], { text: "", links: [{ source: "project://database/Assets/Widgets/Wrapper.uxml?fileID=1&guid=1234567890abcdef1234567890abcdef&type=3#Wrapper", index: 1 }], styles: [], assets: [] });
    assert.deepEqual(result.files[1].links, [{ source: "Item.uxml", index: 2 }, { source: "../Layout.uxml", index: 0 }]);
    assert.match(result.files[2].text, /name="title"/);
    assert.deepEqual(result.files[1].styles, [{ source: "Theme.uss", index: 0 }, { source: "Local.uss", index: 1 }]);
    assert.deepEqual(result.files[2].styles, [{ source: "Theme.uss", index: 0 }]);
    assert.deepEqual(result.stylesheets, [{ text: ".card { color: red; }", assets: [], imports: [] }, { text: ".card { color: blue; }", assets: [], imports: [] }]);
    const cancelled = await readLinkedTemplates(root, layout, text, () => false);
    assert.equal(cancelled.files.length, 1);
  } finally {
    await fs.rm(sandbox, { recursive: true, force: true });
  }
});


it("resolves nested USS and TSS imports through their owners without outside reads", async () => {
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), "greg-uss-imports-"));
  const root = path.join(tmp, "project");
  const layout = path.join(root, "Layout.uxml");
  const text = '<UXML><Template name="Card" src="Card.uxml"/></UXML>';
  try {
    await fs.mkdir(path.join(root, "Themes"), { recursive: true });
    await fs.writeFile(layout, text);
    await fs.writeFile(path.join(root, "Card.uxml"), '<UXML><Style src="Main.uss"/></UXML>');
    await fs.writeFile(path.join(root, "Main.uss"), [
      '/* @import url("Ignored.uss"); */',
      '@import url("Themes/Palette.tss");',
      '@import url("../Outside.uss");',
      '@import url("https://example.invalid/Outside.uss");',
      '@media fake { @import url("Ignored.uss"); }',
      '@import url("Ignored.uss");',
      'Label { color: red; }',
    ].join("\n"));
    await fs.writeFile(path.join(root, "Themes", "Palette.tss"), '@import /* gap */ url("Nested.uss"); Label { color: blue; }');
    await fs.writeFile(path.join(root, "Themes", "Nested.uss"), '@import url("../Main.uss"); Label { background-image: url("icon.png"); }');
    await fs.writeFile(path.join(root, "Themes", "icon.png"), png);
    await fs.writeFile(path.join(root, "Ignored.uss"), 'Label { color: yellow; }');
    await fs.writeFile(path.join(tmp, "Outside.uss"), 'Label { color: yellow; }');
    const result = await readLinkedTemplates(root, layout, text, () => true);
    assert.equal(result.stylesheets.length, 3);
    assert.deepEqual(result.stylesheets.map(sheet => sheet.imports.map(link => link.index)), [[1], [2], [0]]);
    assert.deepEqual(result.stylesheets[2].assets, [{ source: "icon.png", index: 0 }]);
    assert.equal(result.assets.length, 1);
    await fs.writeFile(path.join(root, "Main.uss"), '@import url("Themes/Palette.tss");'.repeat(17));
    const capped = await readLinkedTemplates(root, layout, text, () => true);
    assert.equal(capped.limited, true);
    assert.equal(capped.stylesheets[0].imports.length, 16);
  } finally {
    await fs.rm(tmp, { recursive: true, force: true });
  }
});

it("loads ordered root styles with their imports and distinct background origins", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "greg-cascade-"));
  const layout = path.join(root, "Screen.uxml");
  try {
    await fs.mkdir(path.join(root, "Theme"));
    await fs.writeFile(layout, '<UXML><Style src="Main.uss"/><Style src="Later.uss"/></UXML>');
    await fs.writeFile(path.join(root, "Main.uss"), '@import url("Theme/Palette.tss"); .tile { background-image: url("icon.svg"); }');
    await fs.writeFile(path.join(root, "Later.uss"), ".tile { color: red; }");
    await fs.writeFile(path.join(root, "Theme", "Palette.tss"), '.tile { background-image: url("icon.svg"); }');
    await fs.writeFile(path.join(root, "icon.svg"), "<svg id='root'/>");
    await fs.writeFile(path.join(root, "Theme", "icon.svg"), "<svg id='import'/>");
    const result = await readLinkedLayoutStyles(root, layout, ["Main.uss", "Later.uss"], () => true);
    assert.deepEqual(result.roots, [{ source: "Main.uss", index: 0 }, { source: "Later.uss", index: 1 }]);
    assert.deepEqual(result.stylesheets[0].imports, [{ source: "Theme/Palette.tss", index: 2 }]);
    assert.deepEqual(result.stylesheets[0].assets, [{ source: "icon.svg", index: 0 }]);
    assert.deepEqual(result.stylesheets[2].assets, [{ source: "icon.svg", index: 1 }]);
    assert.deepEqual(result.assets, [{ svg: "<svg id='root'/>" }, { svg: "<svg id='import'/>" }]);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

it("keeps identical template and USS image names relative to their own source files", async () => {
  const sandbox = await fs.mkdtemp(path.join(os.tmpdir(), "greg-template-image-"));
  const root = path.join(sandbox, "project");
  const layout = path.join(root, "Assets", "Layout.uxml");
  const template = path.join(root, "Assets", "Reusable", "Card.uxml");
  const style = path.join(path.dirname(template), "Style", "Card.uss");
  const layoutText = '<UXML><Template name="Card" src="Reusable/Card.uxml"/></UXML>';
  const foreground = '<svg viewBox="0 0 8 8"><rect width="8" height="8" fill="#123456"/></svg>';
  const background = '<svg viewBox="0 0 8 8"><circle cx="4" cy="4" r="4" fill="#654321"/></svg>';
  const projectIcon = "project://database/Assets/Reusable/icon.svg?fileID=1&guid=1234567890abcdef1234567890abcdef&type=3#Icon";
  try {
    await fs.mkdir(path.dirname(style), { recursive: true });
    await fs.mkdir(path.join(root, "ProjectSettings"));
    await fs.writeFile(path.join(root, "ProjectSettings", "ProjectVersion.txt"), "m_EditorVersion: 6000.4.12f1");
    await fs.writeFile(layout, layoutText);
    await fs.writeFile(template, '<UXML><Style src="Style/Card.uss"/>'
      + '<Image source="icon.svg"/><Button icon-image="' + projectIcon.replaceAll("&", "&amp;") + '"/>'
      + '<foreign:Image xmlns:foreign="Other" source="Style/icon.svg"/>'
      + '<VisualElement style="background-image: url(&quot;inline.svg&quot;);"/>'
      + '<VisualElement style="background-image: url(&quot;ignored-inline.svg&quot;); background-image: none;"/>'
      + '<Image source="../../../external.svg"/><Image source="OutsideLink.svg"/></UXML>');
    await fs.writeFile(style, '.paint { background-image: url("icon.svg"); }'
      + '.photo { background-image: url("photo.png"); }'
      + '/* .ignored { background-image: url("unreferenced.svg"); } */'
      + '.outside { background-image: url("../../../../external.svg"); }');
    await fs.writeFile(path.join(path.dirname(template), "icon.svg"), foreground);
    await fs.writeFile(path.join(path.dirname(template), "inline.svg"), foreground);
    await fs.writeFile(path.join(path.dirname(template), "ignored-inline.svg"), background);
    await fs.writeFile(path.join(path.dirname(style), "icon.svg"), background);
    await fs.writeFile(path.join(path.dirname(style), "photo.png"), png);
    await fs.writeFile(path.join(path.dirname(style), "unreferenced.svg"), background);
    await fs.writeFile(path.join(sandbox, "external.svg"), background);
    if (process.platform !== "win32") await fs.symlink(path.join(sandbox, "external.svg"), path.join(path.dirname(template), "OutsideLink.svg"));
    const snapshot = await readLinkedTemplates(root, layout, layoutText, () => true);
    assert.deepEqual(snapshot.files[1].assets, [{ source: "icon.svg", index: 0 }, { source: projectIcon, index: 0 }, { source: "inline.svg", index: 1 }]);
    assert.deepEqual(snapshot.stylesheets[0].assets, [{ source: "icon.svg", index: 2 }, { source: "photo.png", index: 3 }]);
    assert.deepEqual(snapshot.assets, [{ svg: foreground }, { svg: foreground }, { svg: background }, { data: "data:image/png;base64," + png.toString("base64") }]);
  } finally {
    await fs.rm(sandbox, { recursive: true, force: true });
  }
});


it("previews extensionless uGUI Resources inside the owning layout and workspace", async t => {
  const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), "greg-ugui-art-")));
  t.after(() => fs.rm(root, { force: true, recursive: true }));
  const directory = path.join(root, "Theme");
  const layout = path.join(directory, "Panel.gregui.json");
  const icons = path.join(directory, "Resources", "Icons");
  const projectResources = path.join(root, "Assets", "Resources");
  await Promise.all([fs.mkdir(icons, { recursive: true }), fs.mkdir(projectResources, { recursive: true })]);
  await fs.writeFile(layout, "{}");
  await fs.writeFile(path.join(icons, "Status.png"), png);
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 2 1"><rect width="2" height="1"/></svg>';
  await fs.writeFile(path.join(icons, "Mark.svg"), svg);
  await fs.writeFile(path.join(projectResources, "Backdrop.png"), png);
  assert.deepEqual(await readUguiPreviewImage(root, layout, "Icons/Mark"), { svg });
  assert.deepEqual(await chooseUguiImage(root, layout, path.join(icons, "Mark.svg")), { reference: "Icons/Mark", image: { svg } });
  assert.equal((await chooseUguiImage(root, layout, path.join(projectResources, "Backdrop.png")))?.reference, "Backdrop");
  await fs.writeFile(path.join(directory, "NotAResource.svg"), svg);
  assert.equal(await chooseUguiImage(root, layout, path.join(directory, "NotAResource.svg")), undefined);
  const preferred = path.join(directory, "Resources", "Backdrop.svg");
  await fs.writeFile(preferred, svg);
  assert.equal(await chooseUguiImage(root, layout, path.join(projectResources, "Backdrop.png")), undefined);
  await fs.writeFile(path.join(icons, "Oversized.svg"), " ".repeat(24 * 1024 + 1));
  assert.deepEqual(await chooseUguiImage(root, layout, path.join(icons, "Oversized.svg")), { reference: "Icons/Oversized", image: undefined });
  assert.deepEqual(await readUguiPreviewImage(root, layout, "Icons/Status"), { data: `data:image/png;base64,${png.toString("base64")}` });
  assert.deepEqual(await readUguiPreviewImage(root, layout, "Backdrop"), { svg });
  for (const reference of ["../Assets/Resources/Backdrop", "Icons/../Icons/Mark", "/Icons/Mark", "Icons//Mark", "Icons/Mark.svg", "http://host/mark"])
    assert.equal(await readUguiPreviewImage(root, layout, reference), undefined);
  await fs.writeFile(path.join(icons, "Status.svg"), svg);
  assert.equal(await readUguiPreviewImage(root, layout, "Icons/Status"), undefined);
  assert.equal(await chooseUguiImage(root, layout, path.join(icons, "Status.svg")), undefined);
  if (process.platform !== "win32") {
    await fs.symlink(path.join(projectResources, "Backdrop.png"), path.join(icons, "External.png"));
    assert.equal(await readUguiPreviewImage(root, layout, "Icons/External"), undefined);
  }
});


it("maps trusted theme SVG artwork onto the fixed PNG addresses for preview", async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "greg-theme-art-preview-"));
  t.after(() => fs.rm(root, { force: true, recursive: true }));
  const art = path.join(root, "Art");
  const other = path.join(root, "Other");
  await Promise.all([fs.mkdir(art), fs.mkdir(other)]);
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="160" height="100"/>';
  await fs.writeFile(path.join(art, "start-logo.svg"), svg);
  await fs.writeFile(path.join(art, "start-server-aisle.png"), png);
  await fs.writeFile(path.join(art, "greg-mark.svg"), " ".repeat(24 * 1024) + svg);
  await fs.writeFile(path.join(art, "unrelated.svg"), svg);
  assert.deepEqual(await readThemeArtworkPreview(art, root), { images: [
    { name: "start-logo.png", svg },
    { name: "start-server-aisle.png", data: `data:image/png;base64,${png.toString("base64")}` },
  ], skipped: 1 });
  await assert.rejects(readThemeArtworkPreview(art, other), /Art folder inside a trusted workspace/);
  await fs.writeFile(path.join(art, "start-logo.png"), png);
  await assert.rejects(readThemeArtworkPreview(art, root), /Choose either PNG or SVG/);
});

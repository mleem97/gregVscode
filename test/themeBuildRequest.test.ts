import { test } from "node:test";
import * as assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import * as path from "node:path";
import { createThemeBuildRequest, preserveThemeTextureSize, readThemeBuildRequest } from "../src/themeBuildRequest";
import { GREGCORE_RUNTIME_SCREENS } from "../src/uiTemplates";

test("the portable theme request preserves only the seven named source files", async t => {
  const root = await mkdtemp(path.join(tmpdir(), "gregui-requests-"));
  t.after(() => rm(root, { force: true, recursive: true }));
  const screens = path.join(root, "Screens");
  const sibling = path.join(root, "Other");
  await Promise.all([mkdir(screens), mkdir(sibling)]);
  const source = Object.fromEntries([...GREGCORE_RUNTIME_SCREENS.map(item => item.file), "MainMenu.uss", "Workspace.uss"]
    .map(file => [file, file + " Ä\r\n"]));
  await Promise.all(Object.entries({ ...source, "Note.cs": "unrelated" }).map(([file, text]) =>
    writeFile(path.join(screens, file), text)));
  const request = path.join(root, "request.json");
  const encoded = await createThemeBuildRequest(screens, [root]);
  await writeFile(request, encoded);
  assert.deepEqual(await readThemeBuildRequest(request), { sources: source, artwork: {} });
  await writeFile(request, encoded + " ".repeat(4 * 1024 * 1024));
  await assert.rejects(readThemeBuildRequest(request), /encoded theme source is too large/);
  await assert.rejects(createThemeBuildRequest(screens, [sibling]), /trusted workspace/);

  const invalid = JSON.parse(encoded);
  invalid.sources["../Editor/Run.cs"] = invalid.sources["MainMenu.uxml"];
  delete invalid.sources["MainMenu.uxml"];
  await writeFile(request, JSON.stringify(invalid));
  await assert.rejects(readThemeBuildRequest(request), /Invalid theme source/);

  await writeFile(path.join(screens, "MainMenu.uxml"), "a".repeat(256 * 1024 + 1));
  await assert.rejects(createThemeBuildRequest(screens, [root]), /oversized/);

  if (process.platform !== "win32") {
    const linked = path.join(screens, "Workspace.uss");
    await rm(linked);
    await symlink(path.join(screens, "MainMenu.uss"), linked);
    await assert.rejects(createThemeBuildRequest(screens, [root]), /Invalid or oversized theme input/);
  }
});

test("theme requests include only named artwork and keep PNG bytes intact", async t => {
  const root = await mkdtemp(path.join(tmpdir(), "gregui-art-"));
  t.after(() => rm(root, { force: true, recursive: true }));
  const screens = path.join(root, "Screens");
  const art = path.join(root, "Art");
  await Promise.all([mkdir(screens), mkdir(art)]);
  await Promise.all([...GREGCORE_RUNTIME_SCREENS.map(item => item.file), "MainMenu.uss", "Workspace.uss"]
    .map(file => writeFile(path.join(screens, file), file)));
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jf6sAAAAASUVORK5CYII=", "base64");
  await writeFile(path.join(art, "greg-mark.png"), png);
  await writeFile(path.join(art, "unrelated.png"), png);
  const request = path.join(root, "request.json");
  const encoded = await createThemeBuildRequest(screens, [root], art);
  const data = JSON.parse(encoded);
  assert.equal(data.version, 2);
  assert.deepEqual(Object.keys(data.artwork), ["greg-mark.png"]);
  await writeFile(request, encoded);
  assert.deepEqual((await readThemeBuildRequest(request)).artwork, { "greg-mark.png": png });
  await assert.rejects(createThemeBuildRequest(screens, [screens], art), /Art folder inside a trusted workspace/);

  await writeFile(request, JSON.stringify({ ...data, artwork: { "../Screens/MainMenu.uxml": png.toString("base64") } }));
  await assert.rejects(readThemeBuildRequest(request), /Invalid theme artwork file/);
  const oversized = Buffer.from(png);
  oversized.writeUInt32BE(4097, 16);
  await writeFile(request, JSON.stringify({ ...data, artwork: { "greg-mark.png": oversized.toString("base64") } }));
  await assert.rejects(readThemeBuildRequest(request), /Invalid or oversized theme PNG/);
  const duplicateHeader = Buffer.concat([png.subarray(0, 33), png.subarray(8)]);
  await writeFile(request, JSON.stringify({ ...data, artwork: { "greg-mark.png": duplicateHeader.toString("base64") } }));
  await assert.rejects(readThemeBuildRequest(request), /Invalid or oversized theme PNG/);
  await writeFile(request, JSON.stringify({ ...data, artwork: { "greg-mark.png": png.toString("base64") + "\n" } }));
  await assert.rejects(readThemeBuildRequest(request), /Invalid theme artwork encoding/);

  const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="160" height="100"/>');
  await writeFile(path.join(art, "start-logo.svg"), svg);
  const withSvg = await createThemeBuildRequest(screens, [root], art);
  const newData = JSON.parse(withSvg);
  await writeFile(request, withSvg.replace('"start-logo.svg":', '"start-logo.svg":"Zm9v","start-logo.svg":'));
  await assert.rejects(readThemeBuildRequest(request), /Duplicate property/);
  await writeFile(request, withSvg.replace('"artwork":', '"artwork":{},"artwork":'));
  await assert.rejects(readThemeBuildRequest(request), /Duplicate property/);
  assert.equal(newData.version, 3);
  assert.deepEqual(Object.keys(newData.artwork), ["start-logo.svg", "greg-mark.png"]);
  await writeFile(request, withSvg);
  assert.deepEqual((await readThemeBuildRequest(request)).artwork,
    { "start-logo.svg": svg, "greg-mark.png": png });
  await writeFile(request, JSON.stringify({ ...newData, version: 2 }));
  await assert.rejects(readThemeBuildRequest(request), /Invalid theme artwork file/);
  await writeFile(request, JSON.stringify({ ...newData, artwork: { ...newData.artwork, "start-logo.png": png.toString("base64") } }));
  await assert.rejects(readThemeBuildRequest(request), /Choose either PNG or SVG/);
  await writeFile(path.join(art, "start-logo.png"), png);
  await assert.rejects(createThemeBuildRequest(screens, [root], art), /Choose either PNG or SVG/);
  await writeFile(request, JSON.stringify({ ...newData, artwork: {
    "start-logo.svg": Buffer.alloc(256 * 1024 + 1, 0x20).toString("base64"),
  } }));
  await assert.rejects(readThemeBuildRequest(request), /Invalid.*theme (artwork|SVG)/);
});


test("custom artwork keeps Unity GUIDs and disables independent power-of-two resampling", () => {
  const original = [
    "fileFormatVersion: 2", "guid: original-guid", "TextureImporter:", "  npotScale: 1",
    "  maxTextureSize: 2048", "  platformSettings:", "  - buildTarget: Standalone", "    maxTextureSize: 1024",
  ].join("\r\n") + "\r\n";
  const updated = preserveThemeTextureSize(original);
  assert.match(updated, /guid: original-guid\r\n/);
  assert.match(updated, /nPOTScale: 0\r\n/);
  assert.equal((updated.match(/maxTextureSize: 4096/g) ?? []).length, 2);
  assert.throws(() => preserveThemeTextureSize("Importer:"), /Missing texture size setting/);
});

import { constants } from "node:fs";
import { access, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import * as path from "node:path";
import { test } from "node:test";
import assert from "node:assert/strict";
import { preparePortableResources } from "../src/portableSvg";

test("staged Resources reject colliding SVG names and unsupported files", async t => {
  const root = await mkdtemp(path.join(tmpdir(), "gregui-svg-"));
  t.after(() => rm(root, { force: true, recursive: true }));
  await writeFile(path.join(root, "Status.SVG"), "");
  await writeFile(path.join(root, "status.png"), "");
  await assert.rejects(preparePortableResources(root), /use the same path/);
  await rm(path.join(root, "Status.SVG"));
  await writeFile(path.join(root, "Extra.cs"), "");
  await assert.rejects(preparePortableResources(root), /Unsupported Resources input/);
});

test("non-square SVGs become transparent sprite textures of the same aspect ratio", async t => {
  const bin = process.env.GREGUI_RSVG_CONVERT || "/usr/bin/rsvg-convert";
  if (!await access(bin, constants.X_OK).then(() => true, () => false)) {
    t.skip("rsvg-convert is not installed");
    return;
  }
  const root = await mkdtemp(path.join(tmpdir(), "gregui-svg-"));
  t.after(() => rm(root, { force: true, recursive: true }));
  const folder = path.join(root, "Icons");
  await mkdir(folder);
  const original = path.join(folder, "Health.svg");
  await writeFile(original, '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 80"><rect x="4" y="4" width="152" height="72" fill="#26bdb4"/></svg>');
  await writeFile(original + ".meta", "source metadata");
  await preparePortableResources(root);
  const png = await readFile(path.join(folder, "Health.png"));
  assert.equal(png.readUInt32BE(16), 1024);
  assert.equal(png.readUInt32BE(20), 512);
  assert.equal(png[25], 6);
  assert.match(await readFile(path.join(folder, "Health.png.meta"), "utf8"), /spriteMode: 1/);
  await assert.rejects(access(original), { code: "ENOENT" });
  await assert.rejects(access(original + ".meta"), { code: "ENOENT" });
});

test("cancelling a portable build stops an active converter without writing a sprite", { skip: process.platform === "win32" }, async t => {
  const root = await mkdtemp(path.join(tmpdir(), "gregui-svg-abort-"));
  const previous = process.env.GREGUI_RSVG_CONVERT;
  t.after(async () => {
    if (previous === undefined) delete process.env.GREGUI_RSVG_CONVERT;
    else process.env.GREGUI_RSVG_CONVERT = previous;
    await rm(root, { force: true, recursive: true });
  });
  const folder = path.join(root, "Resources");
  const bin = path.join(root, "converter");
  const ready = path.join(root, "ready");
  await mkdir(folder);
  await writeFile(bin, `#!${process.execPath}
require("node:fs").writeFileSync(${JSON.stringify(ready)}, "");
setInterval(() => {}, 1000);`, { mode: 0o700 });
  await writeFile(path.join(folder, "Health.svg"), "<svg/>");
  process.env.GREGUI_RSVG_CONVERT = bin;
  const controller = new AbortController();
  const stopped = assert.rejects(preparePortableResources(folder, controller.signal), { name: "AbortError" });
  try {
    for (let attempt = 0; attempt < 75; attempt++) {
      if (await access(ready).then(() => true, () => false)) break;
      await new Promise(resolve => setTimeout(resolve, 20));
    }
    await access(ready);
  } finally { controller.abort(); }
  await stopped;
  await assert.rejects(access(path.join(folder, "Health.png")), { code: "ENOENT" });
});

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { promisify } = require("node:util");
const { buffer } = require("node:stream/consumers");
const yauzl = require("yauzl");
const manifest = require("../package.json");

async function verify() {
  assert.equal(fs.readFileSync("VERSION", "utf8").trim(), manifest.version);
  const expected = new Set([
    "extension.vsixmanifest",
    "[Content_Types].xml",
    "extension/LICENSE.txt",
    "extension/changelog.md",
    "extension/readme.md",
    "extension/VERSION",
    "extension/package.json",
    "extension/docs/ui-authoring.md",
  ]);
  const assets = new Set([
    "docs/ui-authoring.md",
    "VERSION",
    "tools/docs/coverage.md",
  ]);
  for (const name of [
    "LICENSE",
    "NOTICE",
    "README.md",
    "SECURITY.md",
    "VERSION",
    "Mono.Cecil-LICENSE.txt",
    "greglint.dll",
    "greglint.runtimeconfig.json",
    "greglint.deps.json",
    "Mono.Cecil.dll",
    "Mono.Cecil.Mdb.dll",
    "Mono.Cecil.Pdb.dll",
    "Mono.Cecil.Rocks.dll",
  ])
    assets.add("tools/greglint/" + name);
  for (const directory of [
    "media",
    "language",
    "schemas",
    "snippets",
    "templates",
    "src",
  ]) {
    for (const file of fs.readdirSync(directory, {
      recursive: true,
      withFileTypes: true,
    })) {
      if (!file.isFile()) continue;
      const name = path
        .relative(".", path.join(file.parentPath, file.name))
        .split(path.sep)
        .join("/");
      if (directory === "src") {
        const js = "out/" + name.replace(/\.ts$/, ".js");
        assets.add(js);
        assets.add(js + ".map");
      } else assets.add(name);
    }
  }
  for (const file of assets) expected.add("extension/" + file);
  const zip = await promisify(yauzl.open)(
    manifest.name + "-" + manifest.version + ".vsix",
    { lazyEntries: true },
  );
  const read = promisify(zip.openReadStream.bind(zip));
  await new Promise((resolve, reject) => {
    zip.on("error", reject);
    zip.on("end", resolve);
    zip.on("entry", async (entry) => {
      try {
        const name = entry.fileName;
        assert(expected.delete(name), "Unexpected or duplicate entry " + name);
        const data = await buffer(await read(entry));
        const file = name.slice("extension/".length);
        if (assets.has(file)) assert(data.equals(fs.readFileSync(file)), file);
        if (file === "package.json")
          assert.deepEqual(JSON.parse(data.toString()), manifest);
        zip.readEntry();
      } catch (error) {
        zip.close();
        reject(error);
      }
    });
    zip.readEntry();
  });
  assert.deepEqual([...expected], []);
  console.log("Verified all " + zip.entryCount + " VSIX entries.");
}
verify().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});

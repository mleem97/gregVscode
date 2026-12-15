const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { tmpdir } = require("node:os");

// Simulates only the editor process boundary. Real player tests are separate.
function operator(root) {
  const editor = path.join(root, "Unity");
  fs.writeFileSync(
    editor,
    `#!/usr/bin/env node
const fs=require("node:fs"),path=require("node:path");
const value=flag=>process.argv[process.argv.indexOf(flag)+1];
if(process.argv.includes("-version")) { console.log("6000.4.12f1"); process.exit(0) }
const prefab=process.argv.includes("-greguiOutput");
const file=prefab?value("-greguiOutput"):"Build/GregCoreTheme/Windows64/"+"a".repeat(32)+"/gregcore-runtime-theme";
fs.mkdirSync(path.dirname(file),{recursive:true});
fs.writeFileSync(file,"UnityFS fixture");
fs.writeFileSync(value("-logFile"),(prefab?"GregUI uGUI bundle built for StandaloneWindows64 at ":"GregCore runtime theme built with Unity 6000.4.12f1 at ")+file);
`,
    { mode: 0o755 },
  );
  return editor;
}

if (require.main === module)
  test(
    "build CLIs validate inputs and stage immutable outputs",
    { skip: process.platform === "win32" },
    async (t) => {
      const root = fs.mkdtempSync(path.join(tmpdir(), "greg-package-"));
      t.after(() => fs.rmSync(root, { recursive: true, force: true }));
      const editor = operator(root);
      const pkg = path.join(root, "package"),
        screens = path.join(pkg, "Runtime/Screens"),
        resources = path.join(root, "Resources");
      fs.mkdirSync(resources);
      fs.cpSync("templates/gregui-runtime", screens, { recursive: true });
      for (const name of ["MainMenu", "Workspace"])
        fs.writeFileSync(path.join(screens, name + ".uss"), ".root{}");
      const art = path.join(pkg, "Runtime/Art");
      fs.mkdirSync(art);
      fs.writeFileSync(
        path.join(art, "greg-mark.png"),
        Buffer.from(
          "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
          "base64",
        ),
      );
      fs.writeFileSync(
        path.join(art, "greg-mark.png.meta"),
        "TextureImporter:\n  nPOTScale: 1\n",
      );
      const request = path.join(root, "theme.json");
      fs.writeFileSync(
        request,
        await require("../out/src/themeBuildRequest").createThemeBuildRequest(
          screens,
          [root],
          art,
        ),
      );
      const layout = path.join(root, "screen.json");
      fs.writeFileSync(
        layout,
        JSON.stringify({
          format: "gregui-layout-v1",
          system: "ugui",
          nodes: [{ type: "Panel", children: [] }],
        }),
      );
      const metadata = path.join(pkg, "package.json");
      fs.writeFileSync(metadata, "{}");
      const run = (name, args, expected) => {
        const p = spawnSync(
          process.execPath,
          ["out/src/build" + name + ".js", ...args],
          { encoding: "utf8", env: { ...process.env, TMPDIR: root } },
        );
        assert.equal(p.status, expected, p.stderr);
        return p.stderr;
      };
      const theme = [request, pkg, editor, "Win64", root],
        prefab = [layout, pkg, editor, "Win64", root, "test", resources];
      assert.match(run("ThemeRequest", [], 1), /Usage/);
      assert.match(run("UguiLayout", [], 1), /Usage/);
      assert.match(run("ThemeRequest", theme, 1), /trusted/);
      fs.writeFileSync(
        metadata,
        JSON.stringify({
          unity: "6000.4",
          unityRelease: "12f1",
          name: "com.gregframework.ui",
          dependencies: {},
        }),
      );
      fs.symlinkSync(layout, path.join(pkg, "linked"));
      assert.match(run("ThemeRequest", theme, 1), /regular files/);
      fs.unlinkSync(path.join(pkg, "linked"));
      run("ThemeRequest", theme, 0);
      run("UguiLayout", prefab, 0);
      for (const file of ["test.bundle", "gregcore-runtime-theme"])
        assert.equal(
          fs.readFileSync(path.join(root, file), "utf8"),
          "UnityFS fixture",
        );
      assert.match(run("UguiLayout", prefab, 1), /existing/);
    },
  );
module.exports = operator;

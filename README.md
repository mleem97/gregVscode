# gregCore Mod Tools (VS Code)

IntelliSense, snippets, scaffolding and GregLint integration for
[gregCore](https://github.com/mleem97/gregCore) Data Center mods —
Lua, JS/TS, Rust and C#.

## Install

- Marketplace: *gregCore Mod Tools* (publisher `mleem97`), or
- Manual: download the `.vsix` from
  [Releases](https://github.com/mleem97/gregVscode/releases), then
  `Extensions → … → Install from VSIX`.

Requires VS Code 1.93+ and the .NET 8 runtime on PATH for bundled GregLint.
Use **GregCore: Show GregLint Version** to verify installation. The
`greglint` task accepts `path`, `rules`, `severityFloor` and `fix`.
See [the rule catalog](https://github.com/mleem97/gregLint/blob/fa923c05a7bfdd624d54a51f4f1b6d0cb30e4975/GregLint/README.md) for all 12 rules.


## Finding mod problems

Open **View → Problems** and select a warning to jump to the relevant range.
Live checks run locally on open documents, including unsaved edits.

| Input | What to check |
| --- | --- |
| C# | Unity quality changes, OnGUI stripping risk, direct activation, MelonLoader and GregMod callbacks, Harmony prefix return types, dynamic IL and missing UI types |
| UXML | DropdownField and PopupField on the tested Data Center IL2CPP profile (build 27202006) |
| Latest.log, Player.log, doctor.json | Unsupported gregCore build, MelonLoader startup failure, Harmony target failure, type or method load errors |

Set `gregcore.sourceDiagnostics` to false to disable these hints. Checks use
text patterns and skip documents over 512,000 UTF-16 units. Each document
shows up to 200 warnings. Verify against the actual game and interop assemblies.
For example, the source check skips MelonLoader OnGUI overrides, while the
compiled GL002 rule can still flag them. Run **GregCore: Lint Mod** for
assembly and manifest checks. Open the logs separately after launching the game.

## Features

Fixed Data Center IMGUI text fields support mouse and keyboard selection, clipboard editing, and optional wrapping in text areas. Password fields accept paste and protect their values from copy and cut.

Use **Layout presets** in the GregUI Builder to start with a group of editable
controls for UI Toolkit, uGUI or IMGUI. See the [UI authoring guide](docs/ui-authoring.md).
The UI Toolkit preview resolves inherited theme variables from the attached USS file.
Move and resize named absolute blocks in GregCore runtime layouts directly into their linked USS draft.
Use the preview size menu to compare narrow, 4:3 and widescreen layouts.
UI Toolkit offers presentation and transparent overlay previews with editable USS edge anchors and direct move/resize for absolute blocks.
Preview referenced local PNGs and simple SVGs from UXML, inline backgrounds and attached USS in a trusted workspace. The uGUI Inspector can browse for Image and RawImage Resources and show them immediately in the canvas.
The Builder groups the hierarchy, canvas and inspector in one workspace and follows the VS Code theme. Open a linked USS in the stylesheet drawer or preview the linked USS/TSS cascade and its local imports.
Preview linked UXML template instances with scoped USS/TSS imports, local PNG/SVG images and nested attribute overrides.
Duplicate editable groups from the hierarchy with one Undo step.
Drag groups before, after or inside compatible containers.
uGUI C# export carries supported inline colors and text sizes into generated controls.
The generated uGUI component can bake an editable Canvas prefab in Unity Edit Mode.
GregUI's Unity editor can export a selected uGUI prefab or hierarchy back into the Builder as a portable layout.
Edit Button, Scrollbar and ScrollRect object links by name in the uGUI Inspector.
Edit IMGUI text styles for both fixed and automatic layouts. Automatic layouts also export native GUILayout dimensions, stretch, scrollbar visibility and choice grids. The fixed layout editor can also generate a renderer for Data Center IMGUI controls, including movable windows, draggable sliders and scrollbars, and single-line, multiline and masked text fields.
Generated uGUI dropdowns and scrollbars include their Unity template and handle setup.
uGUI ScrollView export supports configurable axes, movement and linked scrollbars.
uGUI input fields export their placeholder, input type, character limit and read-only settings. The palette includes TextMeshPro text and input blocks alongside the legacy controls.

| Area | What you get |
|---|---|
| **Lua IntelliSense** | `greg.*` completions (130+ API entries with docs) on `greg.` / `greg.<module>.`, hover docs, lifecycle snippets (`on_init`, `on_update`, …). Toggle: `gregcore.luaIntelliSense`. |
| **JS/TS IntelliSense** | Command *GregCore: Setup JS IntelliSense* copies the bundled `greg.d.ts` + writes `jsconfig.json` into the mod folder — full completion via the built-in TS server. |
| **mod.json + manifest.json** | Schema validation, completion and hover for `**/mod.json` (id/entry/name/version/…) and `**/Mods/manifest.json` (Name/Mods/Library/Plugins). |
| **Snippets** | `gregmod` skeletons + API snippets for Lua, JS/TS, Rust (`greg_mod_*` lifecycle) and C# (`GregMod`, hooks, deps). |
| **Scaffolding** | *GregCore: New Lua/JS/Rust Mod…* — target folder + mod id, placeholders filled, entry file opened. |
| **GregLint** | *GregCore: Lint Mod* runs `greglint` on a file/folder with results in the Problems panel (`$greglint` matcher); `greglint` task type for `tasks.json` (path, severityFloor, fix). |
| **Mod audit** | *GregCore: Audit Mod / Project* checks configs, JSON, changelogs and missing pieces without any binary: mod.json/entry/id/version, JSON syntax + formatting, README, Rust Cargo.toml, project README/CHANGELOG/VERSION + version consistency — results in the Problems panel. |
| **GregUI Builder** | *GregUI: Open Block Layout Editor* edits UXML blocks and USS, or portable `.gregui.json` block layouts for uGUI and IMGUI. Drag palette blocks onto compatible containers in the hierarchy or visual preview, or use click-to-add. The UI Toolkit palette includes reusable `Template`/`Instance` markup, `AttributeOverrides`, and multi-column `Columns`/`Column` UXML blocks. Its Inspector provides typed fields for common text, input, numeric, range, image, list and layout properties, while retaining unrecognized attributes for editing. Custom Unity element types, attributes and component properties use inline fields rather than modal text prompts. Portable layouts have system-specific block palettes, hierarchy editing and common properties. IMGUI supports automatic `GUILayout` blocks and a separate fixed-position `GUIArea` with movable `GUIWindow` containers, `GUI.*(Rect, …)` controls, editable coordinates, state fields, direct canvas move/resize and a scaled approximate preview. uGUI GameObjects can carry component stacks, including namespace-qualified custom components, with common settings editable in the Inspector and target C# generation. Image/RawImage resource loading, filled Image settings, Mask visibility, RectMask2D padding/softness, Shadow/Outline effects and Canvas GraphicRaycaster settings are also emitted. Its 16:9 canvas supports direct block move and resize, and the Inspector edits uGUI RectTransform anchors, pivot, anchored position/size or offsets; generated C# applies the selected geometry to Unity vectors, while the canvas previews an approximation. uGUI resources load by a path relative to a Unity `Resources` folder. The **GregCore check** validates runtime screen IDs, hierarchy, aspect ratio and reader restrictions without Unity; Unity remains needed to preview actual GameObjects/OnGUI rendering and to compile/build the final runtime bundle. UXML files and attributes are retained. |
| **Unity UI starters** | Commands create linked UXML/USS starters plus uGUI and IMGUI C# examples. VS Code needs no Unity installation to author these source files; C# language services use Microsoft's C# extension. Unity is still needed for a game-accurate preview, scene/prefab authoring, compiling game mods and building GregCore's runtime bundle. |

The block editor is a lightweight layout authoring surface, not a Unity rendering engine. Its USS preview deliberately supports only simple selectors and safe common properties; C# export maps common blocks to starter code and does not carry USS or event behavior over. Use Unity's UI Builder for Unity's complete UI Toolkit inspector and live Game view; use Unity's Scene and Inspector for uGUI; edit IMGUI in C#. The GregCore fullscreen AssetBundle exporter has a narrower runtime contract than Unity's UXML format; see the [UI authoring guide](docs/ui-authoring.md) before exporting.

`greg.d.ts` is bundled from gregCore `templates/js/` (same contract);
the Lua API data mirrors `docs/lua-api-reference.md`.

## Configuration

| Setting | Default | Meaning |
|---|---|---|
| `gregcore.greglintPath` | empty | Optional executable override (machine setting) |
| `gregcore.defaultAuthor` | `""` | Author inserted by scaffolds |
| `gregcore.luaIntelliSense` | `true` | Lua completion + hover on/off |

## UI authoring commands

- `GregUI: Open Block Layout Editor` — open the active `.uxml` / `.gregui.json` layout or choose one.
- `GregUI: Create uGUI / IMGUI Block Layout` — choose a Unity system, then edit and save a portable `.gregui.json` layout without Unity.
- `GregUI: Create UI Toolkit Layout` — open a new unsaved `.uxml` starter in the block editor.
- `GregUI: Create GregCore Runtime Layout` — open a packaged Start, Solo Pause, Onboarding, F1 or shortcut HUD starter. The same source check runs in the preview and via **GregCore check**.
- `GregUI: Build Game Bundle…` — use local Unity 6000.4.12f1 to build the GregCore theme or a saved uGUI prefab for the chosen game platform.
- `GregUI: Export Theme Build Request…` — package the saved GregCore theme layouts and styles for a separate Unity build host. The request can also carry custom PNG or SVG artwork. Use **Theme artwork…** in the Builder to preview these files before exporting.
- Build a saved uGUI `.gregui.json` into a GregCore prefab bundle on a separate Unity machine, using the CLI included in the VSIX. The build host can rasterize SVG Resources with `rsvg-convert`.
- `GregUI: Create USS Style Sheet` — open an unsaved USS starter for the paired layout.
- `GregUI: Create uGUI Canvas Script` — open a new unsaved C# starter for a Canvas-based screen.
- `GregUI: Create IMGUI Window Script` — open a new unsaved C# `OnGUI` starter.

The creation commands open untitled editor documents. Use **Save** or **Save As** to choose where to write them. The bundle command uses the files already saved to disk.

Save back into the opened `.uxml` document with **Save** in the builder. If the
same file changed in the text editor after the builder opened, the builder
blocks that save and asks you to reopen it, avoiding a stale overwrite.

## Development

```bash
npm install
npm test        # tsc + node --test (offline, no vscode download)
npm run package # vsce package
```

See [`docs/development.md`](docs/development.md), [`AGENTS.md`](AGENTS.md),
[`CHANGELOG.md`](CHANGELOG.md).

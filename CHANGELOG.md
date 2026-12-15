# Changelog — gregVscode

Format: [Keep a Changelog](https://keepachangelog.com/en/1.0.0/). Version: see [`VERSION`](VERSION)
and `package.json` (both move together).

## [Unreleased]

- Show C#, UXML, loader log and Doctor warnings in Problems with clickable ranges.
- Add host and Builder tests, full-source c8 reporting and a strict coverage check.
- Support Unity 6000.6.12f1 for isolated theme and portable prefab builds.

- Bundle GregLint, add a version command and run tasks with literal arguments.

- Wrap fixed Data Center IMGUI text areas on demand with shared visual rows for text, keyboard navigation and selection.

- Place the caret and drag a text selection with the mouse in fixed Data Center IMGUI fields.

- Select and edit fixed Data Center IMGUI text with the keyboard and clipboard while masking password input and protecting it from copy or cut.

- Preview custom GregCore PNG and SVG artwork from an Art directory without changing the saved layout.

- Carry SVG artwork through GregCore theme requests and rasterize it proportionally at build time.

- Carry optional custom GregCore PNG artwork in a portable theme build request.

- Assign local uGUI sprites and textures with the Inspector file picker and preview them immediately.

- Preview local PNG and SVG Resources in the portable uGUI canvas, including Image aspect-ratio settings.

- Build SVG Resources into uGUI sprites and preserve the aspect ratio of newly added Image blocks by default.

- Bake portable uGUI layouts and their Resources into standalone GregCore prefab bundles on a Unity build host.

- Export a portable GregCore theme request from VS Code and turn it into a game bundle on a Unity build host.

- Edit multiline text and masked passwords in the fixed Data Center IMGUI export.

- Edit single-line text in fixed Data Center IMGUI layouts with explicit keyboard focus.

- Drag fixed IMGUI windows in Data Center with clipped and repositioned child controls.

- Drag horizontal and vertical sliders and scrollbars in the fixed Data Center IMGUI export.

- Export a fixed IMGUI renderer for the Data Center mod runtime alongside the normal Unity script.

- Edit native IMGUI GUILayout size, stretch and scrollbar options, with visual selection grids and initial choice selection.

- Build the GregCore runtime theme or a saved uGUI prefab from VS Code with the selected local Unity editor.

- Preserve internal Button, Scrollbar and ScrollRect object links through Unity export, Inspector editing, duplication and prefab generation.

- Open exported Unity uGUI hierarchies as portable layouts. Preserve imported RectTransform state, parent layout participation and legacy and TMP text settings in generated C#.

- Add an editor-only prefab bake action to generated uGUI scripts. The prefab keeps the generated Unity hierarchy and control references.

- Write direct GregCore canvas move and resize edits into the matching linked USS draft, with Undo and Redo and unchanged UXML bindings.

- Add GregCore runtime layout starters for Start, Solo Pause, Onboarding, F1 and shortcut HUD. Reuse the same source validator in the preview and in GregCore check.

- Move and resize absolute UI Toolkit blocks on the canvas, preserving edge anchors and percentages as UXML inline overrides.

- Edit and preview inline UXML backgrounds using paths relative to the layout or template and preserve their precedence over linked USS.

- Preview local USS/TSS imports and their source-relative backgrounds in the main layout stylesheet cascade.

- Preview nested local USS/TSS imports in UXML templates with source-relative assets and cycle limits.

- Load local PNG and static SVG images, button icons and USS background images for UXML templates with source-relative preview paths.

- Preview USS declared by UXML templates on their instances and attached child scopes, including hosted content placed in template slots.

- Preview linked UXML template instances and nested attribute overrides from a trusted workspace, without changing source files.

- Edit and preview per-control IMGUI text styling and export cached native GUIStyle overrides in fixed and GUILayout layouts.

- Add uGUI TextMeshPro text and input blocks with typed Inspector settings, offline preview and Unity C# export.

- Unify the GregUI Builder workspace with a shared surface, a clear save action and responsive light, dark and high-contrast themes.
- Preview the root-level USS cascade in UXML order while editing one stylesheet.

- Open a layout's linked local USS from the Builder, including package paths in a trusted workspace.

- Preview local USS background images and rebuild supported SVG icons as static geometry for the Builder.

- Preview local static PNG image and button icon references in UI Toolkit layouts from trusted workspaces.

- Add clean UI Toolkit presentation and transparent overlay previews, with simple USS absolute positioning and editable edge offsets.

- Add uGUI input field configuration for placeholder, content type, line type, character limit, read-only and interactability. Mask Password and PIN initial values in the visual editor.

- Configure uGUI ScrollView axes, movement, inertia, wheel sensitivity and native scrollbar visibility in the Builder and C# export.

- Generate complete legacy uGUI dropdown and scrollbar hierarchies with editable selection, direction, thumb size, step count and interactability.

- Carry supported inline colors and font sizes from the Builder into generated uGUI text and controls.

- Drag hierarchy nodes before or after siblings or into compatible containers, with placement feedback and one Undo step.

- Duplicate selected hierarchy subtrees in UXML, uGUI and IMGUI with unique names, preserved component settings and one Undo step.

- Add fixed preview sizes to compare layout at different viewport dimensions. Fixed IMGUI keeps the authored GUIArea ratio while fitting within the selected size.

- Resolve inherited USS variables and fallback values in the UI Toolkit preview, and apply button paint styles to the visible button.

- Add searchable layout presets for UI Toolkit, uGUI and IMGUI, including confirmation groups, a progress panel, a form row and a fixed IMGUI confirmation window.

- Keep the layout open for editing after saving UXML or a portable layout. Each save checks the last version accepted by the Builder against the open document.

### Added

- Preview a bounded USS selector subset including type, class, name, attribute, descendant and direct-child selectors with specificity and source-order cascade. Fetch-capable style values are excluded; unsupported syntax remains in the editable stylesheet without affecting the preview.
- Offline GregUI block editor for UXML and portable `.gregui.json` uGUI/IMGUI layouts with system-specific component palettes, hierarchy/source editing, common component properties in an Inspector, and generated C#; UXML retains editable USS with a safe subset preview. Includes a GregCore fullscreen starter, `GregUiLayoutReader` checks and a Unity-free check of required Start/Pause/Onboarding IDs and hierarchy. Generated C# identifies required manual work; actual Unity rendering, scene authoring and runtime bundle validation still require Unity. See `docs/ui-authoring.md`.
- Add parent-aware UXML palette blocks for reusable `Template`/`Instance` markup and `Columns`/`Column` definitions.
- Add `AttributeOverrides` blocks and nested content under template instances, with Unity-compatible parent checks and Inspector editing.
- Add typed UI Toolkit Inspector controls for common text/input, number/range, image, collection and layout attributes; unknown attributes remain editable. Missing UXML values stay unset, Unity booleans are parsed case-insensitively, and password TextField values are masked in the preview and Inspector.
- Add uGUI Image Resource path, preserve-aspect and raycast-target fields; generated Canvas scripts load Sprite assets from `Resources`.
- Render common UI Toolkit, uGUI and IMGUI controls in the selectable web preview, with passwords masked and large choice lists bounded.
- Add palette-to-container drag-and-drop for UI Toolkit, uGUI and IMGUI layout blocks, with compatible drop-target feedback in the hierarchy and preview.
- Retain unhandled uGUI and IMGUI component attributes, classes and inline styles for emitted elements as metadata in generated C# source comments.
- Add backwards-compatible uGUI GameObject component stacks with an Inspector picker, custom qualified component type entry, and generated `AddComponent<T>()` calls with mapped common settings.
- Add a paired numeric RectTransform Inspector for uGUI anchors, pivot, anchored position/size or offsets, and emit the selected geometry mode as Unity `Vector2` assignments. Manually positioned elements opt out of their parent `LayoutGroup` using `LayoutElement.ignoreLayout`.
- Show configured uGUI RectTransforms against a responsive 16:9 Builder canvas using bounded CSS geometry derived from anchors, pivot and the selected sizing mode.
- Add direct uGUI canvas manipulation: drag blocks to move, use the selected resize grip with pointer or arrow keys, and materialize RectTransform values when moving a flow-layout block.
- Expose uGUI layout-group padding, child alignment, scale flags and reverse arrangement in the component Inspector and generated C#.
- Replace the uGUI component property prompt with inline property name/value controls in the Inspector.
- Add a fullscreen uGUI Canvas block that generates Canvas, CanvasScaler and GraphicRaycaster components with configurable render, sorting, resolution scaling and DPI settings; overlay canvases are rooted in the hierarchy and camera assignment remains a Unity object-reference step.
- Replace modal prompts for custom blocks, UXML attributes and uGUI component types with Inspector or palette controls that keep the authoring flow in the Builder.
- Expand the IMGUI palette and C# export with `GUILayout.RepeatButton`, `HorizontalScrollbar` and `VerticalScrollbar`, including persistent state values and oriented preview controls.
- Add a separate fixed-position IMGUI `GUIArea` workflow with editable `Rect` coordinates, common `GUI.*(Rect, …)` controls, persistent input/range state, and a design-canvas preview that scales uniformly to the screen and restores Unity's GUI matrix.
- Add direct fixed-IMGUI control move/resize on the design canvas, with keyboard resize steps and numeric Inspector editing.
- Add movable fixed-position IMGUI `GUIWindow` blocks with editable title/Rect, child controls, persistent window state and generated drag handles.
- Export common uGUI Image/RawImage resources and fill settings, Mask visibility, RectMask2D padding/softness, Shadow/Outline effects, and Canvas GraphicRaycaster settings. Preserve exact 32-bit layer masks and guard optional image alpha hit testing against unreadable textures.

### Fixed

- Validate internal uGUI component-stack metadata with its own bounded schema, preserve same-named ordinary UXML attributes, and reject conflicting uGUI Graphic stacks before generating code. Emit `GridLayoutGroup.constraintCount` as an integer.
- Preserve the open document's LF/CRLF line endings when saving UXML and USS from the Builder, enforce the 512 KB limit after normalization, and reject hierarchy drops that did not originate from a live node in that Builder.

- Mod audit (`GregCore: Audit Mod / Project`): extension-native checks
  for configs, JSON, changelogs and missing pieces (GA001–GA020 mod
  level, GA010–GA014 project level incl. VERSION consistency), reported
  to the Problems panel. No greglint binary required.
- 17 audit tests (39 total, all offline).

## [1.0.0]

### Added

- Initial release: gregCore Mod Tools for VS Code.
- Lua IntelliSense: `greg.*` completions (130+ entries) + hover docs +
  lifecycle snippets (data mirrors `docs/lua-api-reference.md`).
- JS/TS IntelliSense via bundled `greg.d.ts` + setup command
  (`greg.d.ts` + `jsconfig.json`).
- JSON schemas for `mod.json` and `Mods/manifest.json`.
- Snippets for Lua, JS/TS, Rust, C#.
- Scaffolding commands (Lua/JS/Rust mods with placeholder fill).
- GregLint task provider, `$greglint` problem matcher, lint command.
- 22 offline tests (`node:test`, no VS Code download).

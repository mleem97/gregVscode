# GregUI authoring without Unity

GregCore's VS Code extension provides an offline source authoring path. It does
not embed the Unity editor or reimplement Unity's renderer.

## UI Toolkit: UXML and USS

Save an existing UXML or portable layout from the toolbar and continue editing
with the same selection and Undo history. If VS Code replaces an untitled
starter with a new file on its first save, reopen that file in the Builder.
After an external document change, reopen the Builder on the current source
before saving.

Use **Preview viewport** above the canvas to compare 360 × 640, 800 × 600,
1280 × 720 or 1920 × 1080. Scroll the canvas area when the selected size is
larger than the Builder pane. **Fit panel** restores the default preview size.
UI Toolkit and GUILayout use the selected preview dimensions. uGUI anchors
respond to the selected canvas ratio. Fixed IMGUI scales the GUIArea uniformly
inside those dimensions and keeps its authored coordinates. This control
changes the preview only. It does not write layout values or enter Undo history.

For UI Toolkit, **Presentation** removes editing guides. **Transparent
overlay** also adds a transparency grid behind the layout so you can see which
areas of the screen remain clear. Select a container and set **position** and
the four edges in **More layout properties**, or attach the layout's USS.
The preview applies relative/absolute positioning with simple pixel or percent
offsets. In **Layout guides** or **Transparent overlay**, select an
absolutely positioned block, then drag it to move it. Drag the lower-right
handle, or use its arrow keys, to resize. Hold Shift with an arrow key for
ten-pixel steps. The Builder retains the active edges and percentage units.
General Unity layouts store these edits in UXML. The GregCore runtime
layouts store them in the linked USS draft. Each gesture has one Undo step.
Check the authored overlay over a real camera in Unity to verify the view and input routing.

Click **Preview images** to load up to eight local PNG or simple SVG references from UXML
`Image.source`, `Button.icon-image`, and matching `background-image: url(...)`
rules in an attached USS file. Inline UXML backgrounds can be edited under
**More layout properties → Background image (USS)**, for example
`url("Art/panel.png")` or `none`. Use **Preview images** after changing the
reference. An inline background takes precedence over a stylesheet rule.
Each image path is relative to the UXML or USS file that declares it. The layout must be saved in a
trusted local workspace. Relative paths, Unity project paths, and local
packages listed in the project's manifest are supported. Files outside the workspace,
animated PNGs, unsupported formats and images exceeding the preview limits stay
as placeholders or unpainted backgrounds. The SVG preview supports simple geometry,
solid colors and strokes. Gradients, filters, text, transforms and embedded content
still require Unity for visual verification, as do Unity GUID references.

**USS** opens the stylesheet drawer beneath the canvas, keeping the preview visible. With one root-level `Style src` link, the
Builder opens that file automatically in a trusted local workspace. With several
links, choose one and click **Use linked USS** to edit it. Save new or changed
root links in the layout before opening them. **Open USS…** attaches a file manually.

**Preview cascade** loads up to eight root-linked USS files in UXML order,
including local USS/TSS imports. The graph accepts up to sixteen stylesheets
and 256 KB of stylesheet text. Each background is resolved from the file
that declares it. Edits to the attached stylesheet appear at its position
in the cascade. Removing or reordering existing imports updates the preview
immediately. Save and click **Refresh cascade** after adding a new import or
editing a dependency on disk. The snapshot loads up to sixteen images within
a 1 MiB read budget. **Preview single
USS** returns to the attached stylesheet. Authoring and Unity runtime can
resolve more USS syntax than the Builder preview.

The Builder follows the light, dark or high-contrast VS Code theme. The shared
workspace places the hierarchy and Inspector around the canvas, with the three
areas stacked at narrow editor widths. Choose a block category to browse the
palette or search all categories and layout presets at once.

Select an element and click **Duplicate** in the hierarchy to copy it and all
its children beside the original. The copy retains attributes, namespaces,
class names, inline styles and portable component settings. Named elements
receive unique names ending in `-copy` or a numbered variant. Verify bindings,
existing `view-data-key` values and name-based USS selectors for the copy. Existing template links still
point to the same template. The entire copy is one Undo step. The document
root, stylesheet references, column definitions, individual template override
blocks, top-level uGUI Canvas and fixed IMGUI GUIArea cannot be duplicated.
Individual columns and entire template instances can be duplicated.

Drag an existing hierarchy row onto the middle of a compatible container to
move it inside. Drop near the top or bottom of a row to insert before or after
it. Each move is one Undo step. uGUI anchors and fixed IMGUI coordinates keep
their values and are interpreted relative to the new parent.
With the keyboard, select a row and use **Nest** to move into the previous
sibling or **Unnest** to move after the current parent.

Open **Layout presets** beside the block search to insert a complete group in
one step. UI Toolkit has confirmation and progress panels, uGUI has confirmation
and form rows, and IMGUI has confirmation for both GUILayout and fixed
position windows. The fixed window starts inside a **Screen/group area**.
The Builder inserts into the selected compatible container or its immediate
parent and selects the new group. The entire insert is one Undo step.
All properties and children remain editable. UI Toolkit presets use the
ScreenCatalog USS class names when you attach the corresponding stylesheet.
Connect confirmation actions and progress data in your runtime code.

Open a `.uxml` file and run **GregUI: Open Block Layout Editor**. Search the
grouped palette for Unity 6.4 runtime layout, text, input, range and collection
controls (including `TabView`, `ListView`, `TreeView`, numeric/vector fields,
`ToggleButtonGroup` and `MultiColumnTreeView`). The **Reusable UXML & columns**
group adds root-level `Template` declarations, `Instance` references,
`AttributeOverrides` blocks inside instances, and `Columns`/`Column` definitions
under multi-column lists and trees. An instance accepts child UI elements and
override blocks. An override starts with `element-name`; add one attribute per
overridden value, such as `text` or `tooltip`, in the Inspector. Unity disallows
overriding `class`, `name` and `style`; use USS selectors for per-instance
styling. Added templates, instances and columns receive starter names unique
among siblings of the same type; instances point to the first named template
by default. These helpers
preserve Unity's UXML object syntax and create a `src`
reference to a separate template file; create that referenced `.uxml` file
yourself, then use `Instance` to place it in a visual container. Template
declarations, column metadata and override blocks stay visible in the
hierarchy/source but are omitted from the visual
preview because they do not render as ordinary controls. **Preview templates**
loads the visual content of workspace-local `Template src` files. It supports
nested instances and applies the outermost matching `AttributeOverrides`.
Click an instance to edit its source placement or overrides. Open the template
file itself to change shared content. Save a newly added link before loading
it, or click **Refresh templates** when the referenced files change.

Preview follows up to eight files and six nested template levels, with
512 KB of linked UXML. Relative paths and workspace-local Unity project
and package paths are supported. A cyclic or unavailable instance is left
unexpanded. The preview applies the host layout's active USS and loads
stylesheets declared by linked templates. Root declarations apply within
the template instance, and element-level declarations apply to the element
and its descendants. At equal selector specificity the closest attachment
wins. Refresh the templates after changing their USS on disk. Template
stylesheets can import local USS or TSS via `@import url("Theme.uss");`
before the first rule. Imports keep their source order and image paths.
The preview skips cyclic edges. The load accepts up to sixteen stylesheet
files including imports and 256 KB of stylesheet text.
Authored children are placed inside the first `content-container` declared
in the referenced file and stay editable in the host layout.

The template preview also loads local PNGs and supported static SVGs declared
as UXML image sources, button icons, inline backgrounds or USS backgrounds. A relative
reference is resolved from the UXML or USS file that owns it. This prevents
two files named `icon.svg` in different folders from sharing the wrong
preview. Template assets are limited to sixteen files and 1 MiB of image
data in total. Repeated images also share a per-render budget across the canvas.
Asset-valued attribute overrides, built-in Unity
theme URLs, Resources-based `path` and Unity GUID remapping require Unity.
For host layouts, use **Preview cascade** to include imported stylesheets. Editor-only controls are kept
out of this runtime palette; the full syntax remains available in Source. The
palette tracks Unity's [6000.4 visual element reference](https://docs.unity3d.com/6000.4/Documentation/Manual/UIE-ElementRef.html).
Add blocks, select an element to change its element name, `name`,
`class` and other XML attributes, edit common inline layout values such as
size, spacing, flex direction and colors, reorder elements in the hierarchy,
and use Undo/Redo. You can drag a palette block onto a compatible container in
the hierarchy or visual preview; the editor highlights valid drop targets and
keeps click-to-add and keyboard workflows available. **Custom block** adds a
generic visual element whose exact Unity UXML type can be changed in the
Inspector. The Inspector's inline attribute form edits ordinary UXML attribute
names; namespace-qualified syntax remains available in Source. uGUI component cards also use inline fields for namespace-qualified
custom component types and properties. **Source** exposes the complete XML for
syntax that is easier to author directly. The editor retains existing custom
element names, namespace declarations, attributes, style references and other
nodes when editing.

The Inspector uses checkboxes for boolean values, numeric controls for number
and range fields, choice lists for common Unity enums, and multiline editors
for serialized vector, rectangle, bounds and choices values. It provides
element-specific fields for text and input controls, images, sliders, lists,
scroll views, split views and progress bars. Other inherited or less common
attributes remain available as generic fields, and the complete UXML remains
editable in Source.

The emitted Unity 6.4 markup was imported in an isolated Unity `6000.4.12f1`
project. Unity loaded the relative `Template src`, nested `Instance`, an empty
`text` `AttributeOverrides` value and a `MultiColumnListView` with one
`Column`; instantiating the host produced two root children, an empty overridden
label value, and one imported column. This verifies the serialized UXML
structures, not the VSIX's simplified visual preview or a GregCore game bundle.

Create a paired stylesheet with **GregUI: Create USS Style Sheet**, then click
**USS → Open USS…** in the Builder and select that file. The editor shows the
USS source alongside the layout, previews recognized simple element, `.class`
and `#name` selectors, and saves the stylesheet independently. It retains the
whole stylesheet text; declarations outside the preview subset remain intact.

The preview supports a bounded selector subset: element types, `.class`,
`#name`, attribute presence/equality, descendant and direct-child selectors,
with specificity and source-order cascade. Custom properties declared on
`:root` or matching elements are inherited by descendants. Use an entire
`var(--name)` or `var(--name, fallback)` as the value of a supported property.
The preview resolves values from the attached stylesheet and updates when the
stylesheet or theme class changes. Fetch-capable values such as `url()`
and `expression()` are excluded. Variable resolution uses bounded chains and
supports standalone references. Complex cycles and multi-token substitutions
can differ from Unity. Unsupported selectors, state pseudo-classes,
resources, fonts, bindings, custom controls and runtime data remain
editable as source but do not affect the preview. Unity's UI Builder is the
authoritative renderer and inspector for every UI Toolkit element and property. The Builder keeps its
webview alive while the tab is hidden and checkpoints dirty USS source in
webview state. If the stylesheet changes in VS Code, the Builder preserves the
draft and blocks overwriting the newer file until you copy and reconcile it.
Unity documents UI Toolkit as its retained-mode system with UXML, USS and an
integrated visual builder. This extension reuses the same source files, so the
offline workflow can hand off directly to Unity. See the [Unity 6.4 UI Toolkit
manual](https://docs.unity3d.com/6000.4/Documentation/Manual/UIElements.html).

## uGUI and IMGUI

Run **GregUI: Create uGUI / IMGUI Block Layout** and select the target system.
The Builder opens a portable `.gregui.json` tree with system-specific block
palettes; save it with that extension to reopen it later. The hierarchy,
component names, text/value fields, common attributes and inline layout values
are stored as JSON. The visual preview renders common controls as disabled web controls inside
selectable layout blocks. It remains a web approximation and does not instantiate
Unity components or run Unity layout and event behavior. Use **uGUI C#** or **IMGUI C#** to generate a
script from the current tree. The uGUI palette includes a `Canvas` root block.
It emits a Canvas, CanvasScaler and GraphicRaycaster, with configurable render
mode, sorting, reference resolution, scale mode and DPI-related settings. An
Overlay Canvas is detached to the scene hierarchy root, as Unity requires.
ScreenSpaceCamera output includes a code comment reminding the developer to
assign `Canvas.worldCamera`; the editor cannot serialize a Unity object
reference. WorldSpace mode preserves authored RectTransform geometry. This
lets a layout describe a fullscreen Canvas instead of requiring a pre-existing
Canvas; add an EventSystem in the consuming scene for pointer and keyboard
interaction. The uGUI generator creates GameObjects and `RectTransform`s with
common text, button, toggle,
text field, slider, image and scroll controls. Component stacks also export
common Image fill and Resources settings, RawImage textures, Mask visibility,
RectMask2D padding/axis softness, Shadow/Outline color and offset, and Canvas
GraphicRaycaster blocking options. Positive image alpha hit-test thresholds
are emitted defensively because Unity can reject unreadable or Crunch sprite
textures at runtime.

**Text (TMP)** and **Input field (TMP)** are uGUI blocks for the TextMeshPro
components included in Unity 6.4's uGUI package. Use the Inspector to set a
font asset by its extensionless path under a Unity `Resources` folder, such
as `Fonts/Terminal`. Leave the field blank to use the project's configured
TMP font. TMP text supports alignment, wrapping, rich text, raycast settings
and the existing inline font size and color fields. The web preview shows
rich-text tags literally and uses a browser font.

The TMP input script creates a clipped text viewport, text and optional
placeholder, then applies the selected input mode and initial value. Password
and PIN values are masked in the canvas and Inspector. Initial values are
layout source data and are emitted to C# as strings. Unity applies the character
limit and input validation to interaction with the field. Unity needs the uGUI
package and TMP Essential Resources or a configured TMP font for rendering.


Legacy **Dropdown** and **Scrollbar** blocks export their Unity control
hierarchies, including the dropdown template and scrollbar handle. The dropdown
uses up to 64 non-empty choices and selects the first if the configured initial
option is absent. The scrollbar supports all four directions, thumb fraction,
step count and initial value. Both expose **Interactable** in the Inspector.
Generated controls use Unity's default geometry with no additional sprite
assets. Place them on a Canvas with an EventSystem for input.

For a uGUI **ScrollView**, select the axes, motion, inertia, wheel sensitivity
and scrollbar visibility in the Inspector. The generator clips the content,
adds one wired scrollbar per enabled axis when requested, and applies your
size or RectTransform. Horizontal-only content uses a row. Two-axis content
uses a column that can grow in both directions. Existing layouts without
these settings default to a vertical ScrollView without bars. The web preview
uses browser overflow for the selected axes. Unity handles inertia and
scrollbar visibility in the generated layout.

For a legacy uGUI **Input field**, set a placeholder, native content type,
line type, character limit (0–4096), read-only state and interactability in
the Inspector. Unity permits multiline input for Standard, Autocorrected and
Custom content. The Builder masks password and PIN values in the Inspector and
preview. Authored initial values remain in the layout and generated C#.

The uGUI source also applies inline `color` and `font-size` to text, buttons,
toggles, dropdown captions and text fields. It applies `background-color`
to buttons, toggles, dropdowns, text fields and slider and scrollbar tracks.
Colors accept hex, comma-separated integer
`rgb()`, `rgba()` with decimal alpha, and `transparent`. Font sizes use
pixels or unitless values and round to 1–512. Unsupported values leave the
generated defaults. These mappings read inline styles. Attached USS and its
variables remain part of the UI Toolkit workflow.

The IMGUI starter emits `OnGUI` and
`GUILayout` calls for common containers and controls, including repeat buttons,
horizontal and vertical sliders and scrollbars. These stateful controls keep
their current values in generated fields. Scrollbar thumb size is retained in
the source and emitted, while the web preview labels it as an approximation.
For automatic controls and groups, open **GUILayout options** in the
Inspector. Set a fixed width or height, or give that axis minimum and
maximum dimensions and choose whether it expands. Fixed sizes take
precedence. Unity receives native layout options, while the browser
approximates stretch with its own layout engine. On **ScrollView**, you can
keep either scrollbar visible. Selection grids now show their columns,
and toolbars and selection grids can start on a specific choice index.
Verify generated IMGUI code in Unity before integrating it with a mod.
The tested Data Center IL2CPP build raised a missing
`ExitGUIException(string)` when the test mod called `GUILayout.BeginScrollView`
through MelonLoader's `OnGUI`. A standalone Unity compile does not prove that
these APIs are available through the game's interop assemblies.
Select an IMGUI text block, button, toggle, input, choice bar or window to
open **GUI STYLE**. Set font size, font style, text color (hex), alignment,
and the available word-wrap and rich-text options. Unset fields inherit their
control's active skin style. Generated C# clones that style for the control
and applies text color to its normal, hover, active, focused and selected states.
The browser previews text properties with browser fonts. Unity interprets
rich-text tags when the option is enabled; the browser shows them as text.
For fixed-position IMGUI, add one `GUIArea` as the only root block, then add
`GUI…` controls or movable `GUIWindow` blocks inside it. A `GUIWindow` owns a
persistent `Rect`, exposes its title and geometry in the Inspector, and accepts
fixed-position controls as children; those child coordinates are local to the
window content area. The generated `GUI.Window` callback includes a 24-unit
drag strip at the top. Window blocks cannot be nested in this editor yet. The
Inspector's `x`, `y`, `width` and `height`
values define Unity `Rect`s in the group's top-left coordinate system; the
starter emits `GUI.BeginGroup`/`GUI.EndGroup`, uniformly scales the authored
area to fit and centers it in the screen while restoring `GUI.matrix`, then
emits `GUI.Label`, `GUI.Button`, fields, toggles, sliders, scrollbars, toolbars,
selection grids and `GUI.Window`. The fixed
and `GUILayout` palettes stay separate because Unity's coordinate-based and
automatic layout calls have different placement rules. The fixed canvas uses
a 1280×720 design coordinate space by default. Drag a selected control to move
it; use its corner grip or arrow keys (Shift uses 10-unit steps) to resize it.
The Inspector remains available for exact coordinates. The canvas previews
placement as a scaled web approximation; area `x`/`y` offsets are applied by Unity, while the
preview focuses on the area's local contents. Confirm clipping, input, skin
styles and behavior in the target Unity build. This source exporter does not serialize custom
`GUISkin`s, textures, callbacks or runtime data bindings.

### Fixed IMGUI in Data Center

For a fixed `GUIArea` layout, select **Data Center IMGUI C#** to generate a
renderer class. Add the source to a MelonLoader mod project and instantiate the
class once. Call `Draw()` from the mod's top-level `OnGUI()` while the view is
visible. Compile against Data Center's generated interop assemblies, including
`UnityEngine.IMGUIModule`, `UnityEngine.TextRenderingModule` for styles and
`Unity.InputSystem` for interactive controls and `Il2CppInterop.Runtime`
for text input delegates.
The layout compiles as part of the mod DLL and can be authored in VS Code
without installing Unity.

This export supports fixed labels, boxes, buttons, repeat buttons, toggles,
toolbars, selection grids, and horizontal and vertical sliders and
scrollbars. The choice controls use fixed cells to retain their layout and
initial selection. Range controls expose a generated `…Value` property for
reading and writing. A scrollbar subtracts the visible size from the upper
limit. Its thumb size reflects the proportion of content visible in the
viewport. Grab the thumb or click the track and drag. Arrow buttons and wheel
input remain open for these standalone range blocks. Drag a `GUIWindow`
by its title bar. Child controls move with their window and receive clicks
only inside its visible content. The renderer exposes each window's
current `…Bounds` for reading. Windows retain their authored stacking order
and cannot be nested. Fixed `GUITextField`, `GUITextArea` and
`GUIPasswordField` support keyboard input. Use a generated `…Value` property
to read or replace text, and set **Maximum length** to 1–4096 UTF-16 code
units. The game export defaults to 256. Home, End, arrow keys, Backspace and
Delete control the caret and text. Enter adds a line in a text area or leaves
a single-line field. Text areas keep authored line breaks, with horizontal
and vertical scrolling that follows the caret. Set **Word wrap** to **true**
on a fixed `GUITextArea` to fit text to the field width. In the Data Center
export this is opt-in. The renderer keeps wrapped rows out of the stored value.
Up, Down, Home, End and pointer selection follow those rows. Escape, Tab or a click
elsewhere leave the field. Passwords start empty in the game export. The
export omits their authored initial value and metadata, and the renderer
draws a mask. The mod can still access the runtime value through `…Value`.
Click to set the caret or drag to select text. Text areas support selecting
across lines, and password selection follows the visible mask. Hold Shift
with arrows, Home or End to extend the selection. Ctrl+A
selects the whole field. Ctrl+C and Ctrl+X copy and cut the selected text.
Ctrl+V inserts from the clipboard or replaces the selection. The same
shortcuts accept the Command modifier. Text areas normalize pasted line
endings. A password field accepts paste and typing but leaves its value and
the clipboard unchanged on copy or cut. The host can use
`HasKeyboardFocus` to suspend gameplay hotkeys and should dispose the renderer
on unload. IME composition and automatic
GUILayout layouts remain open for the game target.
**IMGUI C#** remains available for Unity's native API. Wire the generated
button callbacks and integrate input focus with the mod. Interactive controls
use the primary mouse button from Unity's Input System and share the fixed
layout's scale and clipping. Call `ResetInput()` on interactive views
when hiding them or handing focus to another view. The host owns view
visibility, game input blocking, and cursor visibility.

Buttons get TODO callback
methods. Generated code opens as an unsaved C# document; its first comment
gives the matching `.cs` filename to use with **Save As**. The generator keeps
the class name C#-safe and distinct by target (uGUI or IMGUI) even when the
UXML filename contains spaces or punctuation.

CanvasScaler affects the root Canvas in Unity; attaching it to an ordinary
nested panel does not independently scale that panel. Nested Overlay Canvas
blocks receive a generated reminder to move them to the scene hierarchy root.

For uGUI, select a GameObject block and use **Components on this object** in the
Inspector to attach several components to the same object. The picker includes
common uGUI graphics, controls, layout, masking and canvas components; **Custom**
accepts a simple or namespace-qualified C# component type. Add custom component
properties directly in the component card's property-name/value row. Existing layout JSON
without a `components` field remains valid. The C# starter attaches these
components and applies mapped values for common Image, CanvasGroup, layout,
button, toggle, text and sizing settings. Other property values remain in
component metadata comments for manual wiring in C#. A custom type must exist in
the consuming Unity project and derive from `UnityEngine.Component`. Component
stacks are a uGUI GameObject concept and are rejected for IMGUI layouts. Known
Unity component types are matched by their exact Unity namespace; a qualified
third-party type with the same short name stays a generic component. The
generator rejects multiple known `Graphic` components on one GameObject and
integer-only GridLayoutGroup fields are emitted as integers. Custom component
inheritance and package availability still require validation in Unity.

Generated C# includes comments for properties that still need manual wiring.
Some uGUI controls need Inspector setup, such as the camera for a
ScreenSpaceCamera Canvas. For uGUI Image
blocks, set the Sprite Resources path to a Sprite below a Unity `Resources`
folder, using a path relative to that folder, forward slashes, and no file
extension (for example `UI/Confirm`); generated code resolves it with
`Resources.Load<Sprite>`. A missing asset returns `null`, so check the path and
Sprite import settings if the Image stays empty. Image blocks remain placeholders
in IMGUI; customize the generated script for project-specific texture drawing.
Validate both paths in the target Unity project. Use **GregUI: Create uGUI Canvas Script** and
**GregUI: Create IMGUI Window Script** for standalone examples. Generated
snippets have source-shape tests, but are not compiled against each Unity patch
or exercised in a scene by the VSIX. Validate the result in the target project;
the game and Unity version determine which APIs are available.

Generated C# carries comments with original custom attributes, class names and
inline styles for elements it emits or traverses. The generator applies only the
properties it explicitly maps to Unity APIs; these metadata comments keep other
Unity-specific values visible for manual implementation. Children attached to
portable leaf controls that the target API cannot represent are omitted from
generated controls and metadata; edit those in the source editor or Unity.

For portable blocks, the Inspector exposes initial text, toggle and input
values; slider ranges and values; dropdown/toolbar choices; layout spacing;
GridLayout cell size and constraint count; `LayoutElement` dimensions;
`ContentSizeFitter` fit modes; `CanvasGroup` alpha/input flags; and uGUI Image
Sprite Resources paths, aspect preservation and raycast target settings. Additional
attributes remain editable in the source and appear as generic Inspector
fields. `HorizontalLayoutGroup` and `VerticalLayoutGroup` also expose four
padding edges, spacing, child alignment, child control/expand/scale flags and
reverse arrangement; the C# exporter applies those values with `RectOffset`
and `TextAnchor`. The uGUI preview uses a responsive 16:9 canvas. Drag a block to move it,
and drag its selected resize grip to change its size. The first move of a
flow-layout block creates a center-anchored RectTransform from its current
preview bounds. Arrow keys on the resize grip adjust its size, with Shift for a
larger step. The Inspector exposes `RectTransform` anchors and pivot, plus a
choice between anchored position/size and offsets. These geometry modes are
mutually exclusive because Unity's offset setters also change
`anchoredPosition` and `sizeDelta`. The generator writes only the selected mode
to the corresponding Unity `RectTransform` vectors. Manually positioned
elements opt out of their parent's `LayoutGroup` through
`LayoutElement.ignoreLayout`, while siblings without manual geometry remain in
the layout flow. The web preview approximates anchors, positions and sizes with
CSS. It does not simulate Unity's component lifecycle, Canvas scaling or layout
rebuild calculations. This is a
practical component block editor, not a complete graphical
replacement for Unity's component Inspector: arbitrary Unity C# syntax,
serialized component settings, references, custom renderers and event bindings
still belong in the source editor or Unity.
Password field previews and Inspector values are visually masked, but supplied
initial values remain plain text in the layout source and generated C#. This
applies to portable PasswordField and UI Toolkit TextField elements with
`password="true"`; leave the initial value empty for credentials or other
sensitive input.

### Bake an editable uGUI prefab in Unity

1. In the Builder, click **uGUI C#**. Save the script under `Assets/` in
   the Unity project with the filename printed on the first line.
2. With Unity UI (`com.unity.ugui`) available, let Unity compile. Add the
   generated script to a temporary GameObject in Edit Mode.
3. Open the component's context menu and choose **GregUI → Bake Editable
   Prefab**. Pick a path under `Assets/`, then open the resulting asset in
   Prefab Mode.

Unity serializes the generated Canvas, RectTransforms, components and control
references. If the source has no Canvas root, the bake adds an overlay Canvas.
The prefab can be used without the generated script. Connect game events and
data in Unity. Review the project components before baking, since their editor
callbacks can run. Repeating a bake creates a new prefab. Edit Mode baking
is available from the generated component.

### Bring a Unity layout back into the Builder

With GregUI 0.2.0-preview.4 or newer, select a uGUI prefab or a RectTransform
branch in Unity Edit Mode. Choose **Window → GregUI → Export Selected uGUI
Layout** and save a new `.gregui.json` file. Open that file with
**GregUI: Open Block Layout Editor** in VS Code.

The export carries the hierarchy, active objects, RectTransform anchors,
pivots and sizes, Canvas settings, common layout components, legacy text,
TMP text and Images. Resource assets resolve by their Unity `Resources` path.
Unity's Console lists unsupported components, bindings and asset references.
Keep the original prefab as the source for interaction wiring and unsupported
properties. The export excludes password and PIN text.

GregUI 0.2.0-preview.5 also carries native object links for Button target
graphics, Scrollbar handles and target graphics, and ScrollRect content,
viewport and scrollbars. Edit these links by name in a component's Inspector.
Duplicating a group retargets its internal links to the duplicate and keeps
links to objects outside that group. A missing target is shown in the
Inspector and annotated in the generated C#. The generator reconnects
objects after constructing the hierarchy. Unity events and references outside
the exported hierarchy remain in the original prefab.

The pinned authoring project uses Unity `6000.4.12f1`. Generated uGUI scripts
compile with the Unity UI core package installed in the consuming project.
VS Code can edit layouts and generate C# without Unity. [Unity 6.4 uGUI package manual](https://docs.unity3d.com/6000.4/Documentation/Manual/com.unity.ugui.html)

| Unity UI system | Author without Unity | Full visual workflow |
|---|---|---|
| UI Toolkit | UXML blocks/source and USS text in VS Code | Unity UI Builder and Game view |
| uGUI | Portable component block tree (`.gregui.json`) and generated C# | Bake an editable prefab and edit its components in Unity |
| IMGUI | Portable control block tree (`.gregui.json`), generated `OnGUI`/`GUILayout` C# or source in VS Code | C# source and Play mode in Unity |

These are separate Unity UI systems with different layout and lifecycle
models; one shared visual scene format cannot faithfully round-trip all three.
See [Unity 6.4's UI system comparison](https://docs.unity3d.com/6000.4/Documentation/Manual/UI-system-compare.html).

## GregCore runtime bundle export

Run **GregUI: Create GregCore Runtime Layout** and choose Start menu, Solo
pause, Onboarding, F1 workspace or Shortcut HUD. The starters are snapshots
from the GregUI package. To edit an existing game layout, open the matching
`.uxml` directly from `com.gregframework.ui/Runtime/Screens/`.

The preview header checks package-linked screens while you edit. Click
**GregCore check** to check any open UXML explicitly and review its issues.
The check covers required names, types, hierarchy, stylesheet references and
fixed image paths. F1 uses `Workspace.uss` and keeps the navigation, heading and
content slots for runtime data. The shortcut HUD uses the same stylesheet.
Its empty `greg-hud` slot must use `picking-mode="Ignore"` so it leaves game
input available. Start, Pause and Onboarding use `MainMenu.uss`.

Use `ScaleToFit` for foreground images and `ScaleAndCrop` where cropping is
intentional. The export check rejects `StretchToFill`. The general UI Toolkit
canvas still previews that mode for projects that use standard Unity UXML.
Core-bound layouts accept the package Start logo, language icon and F1 mark
at their fixed paths. The check works on the source tree. Unity still validates
the imported asset and style graph.

To move or resize a GregCore runtime block on the canvas, open its linked
`MainMenu.uss` or `Workspace.uss` from the saved layout in a trusted
workspace. The block must have a unique name within its exported screen.
The gesture updates a scoped rule in the USS draft. Use **Undo** or **Redo**
from the toolbar, then click **Save USS** to write it. If the stylesheet uses
imports, load the complete cascade to check which rule takes precedence.
Use the USS drawer for blocks styled by more specific rules.

Save the intended package screens and styles and run **GregUI: Build Game
Bundle…** in VS Code. In a trusted local workspace, choose the Unity project,
the target game platform and the Unity 6000.4.12f1 executable. Choose
**GregCore runtime theme** to export the package screens, or **uGUI prefab
bundle** to select a saved prefab under the project's Assets folder and
choose a `.bundle` destination. The prefab batch command requires GregUI
Unity package 0.2.0-preview.7 or later. The command displays progress and can
reveal the verified output or open the Unity log. Close the same project in
the graphical Unity editor before you start the batch build. On Windows,
Cancel stops Unity itself. Tools launched separately by project scripts
can remain running. Save a new prefab bundle to a volume that supports
hard links so a file created while Unity is building cannot be overwritten.

Unity also offers **Tools → GregUI → Build Runtime Theme Bundle** and
**Tools → GregUI → Build Selected uGUI Bundle**. Install the matching DLL and
bundle together. The game expects the Windows bundle at
`Data Center_Data/StreamingAssets/gregCore/gregcore-runtime-theme` on Windows
and Proton. Standalone uGUI bundles go under
`Data Center_Data/StreamingAssets/gregCore/ugui/`. A mod mounts those
bundles under a Canvas with `GregUguiView.Mount`. For IMGUI, build the
generated C# as part of the mod DLL.

Creating UXML/USS/C# source does not require Unity. For an accurate Unity
preview, uGUI scene/prefab authoring, game-target compilation, or GregCore
fullscreen bundle output, install the matching Unity project/editor and use
the normal game build path.


### Build the theme on a separate Unity machine

Open the theme source in a trusted VS Code workspace and save your changes.
Run **GregUI: Export Theme Build Request…** and choose the
`com.gregframework.ui/Runtime/Screens` directory. The request contains the five
UXML layouts and their two USS files. You can hand that file to a build
operator without installing Unity on your workstation. The files are
transported as UTF-8 text. The build host supplies the matching GregUI package,
including fonts, default artwork, and asset metadata.

To replace artwork, select **Include custom PNG or SVG artwork** and choose a
trusted folder with one or more of these exact names. For each slot, pick
either `.png` or `.svg`.

| Filename without extension | Where it appears |
| --- | --- |
| `start-logo` | Start menu logo |
| `start-server-aisle` | Start menu background |
| `greg-mark` | F1 workspace mark |
| `language-icon` | Start menu language button |
| `GregUiMonitor` | GregUI monitor |

Place only the replacements you want in that folder. The host supplies the
remaining art. Use still PNGs without compressed metadata, at most 4,096 pixels
on an edge, 8,388,608 pixels and 8 MiB per file. Use self-contained UTF-8 SVGs
of up to 256 KiB. The build host rasterizes SVGs to PNG, fitting them
proportionally within 2,048 × 2,048 pixels. Its SVG converter is
`/usr/bin/rsvg-convert` by default. Use `GREGUI_RSVG_CONVERT` for another
absolute executable path. The whole request accepts at most 16 MiB of artwork.

The build keeps the existing Unity asset GUIDs and addresses. It disables
power-of-two resampling for replacements in the temporary project so non-square
images keep their aspect ratio. The background can be cropped by its configured
USS rule.

Use VSIX 1.0.14 or newer on the build host when including SVGs. Earlier PNG
and source-only requests still build.

Open a saved GregCore theme screen in the Builder and choose **Theme artwork…**
to preview that Art folder. The Builder uses the replacement files for the
existing PNG references in the UXML and linked USS. It loads the linked cascade
when needed for the start background. **Clear artwork preview** returns to the
normal preview. This only changes the canvas. Choose the same Art folder when
creating the build request.

The preview supports PNGs of at most 2 MiB each and simple SVGs of at most
24 KiB, within a 3 MiB combined source budget. Build limits are listed above.
The monitor artwork is used by the in-game monitor. Only images referenced by the open layout appear on the canvas.
Complex SVG effects may require a bundle build for visual inspection.

On the build host, extract the VSIX as a ZIP and run the compiled CLI with
Node.js 20 or later, a trusted checkout of `com.gregframework.ui`, a licensed
Unity 6000.4.12f1 editor with the target module, and a fresh output directory.

```bash
mkdir -p ./export
node ./extension/out/src/buildThemeRequest.js \
  ./gregcore-theme.gregui-build.json \
  /path/to/unity/com.gregframework.ui \
  /path/to/Unity/Editor/Unity Win64 ./export
```

Choose `Win64` for the Steam game on Windows or Proton. `Linux64` and
`OSXUniversal` select the other Unity build targets. The CLI creates a
temporary Unity project, builds and validates the theme, and reports the
path of the resulting `gregcore-runtime-theme`. Return that file to the
author for installation at the location above. The destination volume must
support hard links. An existing bundle is preserved. On failure, the CLI
prints the path to the temporary project and its Unity build log.

Run this workflow for theme sources you trust. A build operator reviews
incoming layouts, styles and artwork before Unity imports them. The request
accepts the seven theme text files and the supported artwork replacements.
Additional assets, custom packages and Unity scripts use the normal project workflow.

### Build a uGUI block layout on a separate Unity machine

Save the uGUI `.gregui.json` in the Block Layout Editor. Send the layout
and any Resources it uses to the build operator. No Unity prefab or Unity
installation is needed on the author's machine. On the Unity build host, extract
the VSIX and use the same editor and GregUI package as for the theme.

```bash
mkdir -p ./export
node ./extension/out/src/buildUguiLayout.js ./operations.gregui.json \
  /path/to/unity/com.gregframework.ui \
  /path/to/Unity/Editor/Unity Win64 ./export operations \
  ./Resources
```

Omit the final argument when the layout uses no Resources. When included,
`Resources` must contain the referenced images, fonts or Unity assets together
with their existing `.meta` files and the subdirectory structure used by the
layout. For example, an Image with `spriteResource: Icons/Status` expects
`Resources/Icons/Status.png` imported as Sprite in its matching `.meta` file.
A missing or incompatible referenced asset stops the build. Asset formats
accepted here are PNG, JPEG, TTF, OTF, Unity `.asset`, SVG and their metadata.

For SVG sprites, use an extensionless path such as `Icons/Status` in the same
Image field and put `Icons/Status.svg` under Resources. Use a self-contained
SVG with no external image or document references. Install `rsvg-convert` on
the build host. The CLI uses `/usr/bin/rsvg-convert` by default. To use
another installation, set `GREGUI_RSVG_CONVERT` to its absolute executable path.
The build rasterizes a transparent sprite at up to 1024 pixels per edge and
preserves the SVG's aspect ratio. Do not place another resource at the
same extensionless path. No sprite metadata is needed for SVGs. This
conversion runs on the staged copy and leaves the original SVG editable.

Use **Browse…** beside the Sprite or Texture Resources field to assign a
PNG or SVG from the Inspector. The Builder writes its extensionless Resources
path and immediately previews supported images. This also applies to an Image or
RawImage component on a RectTransform. The selected file stays in its own folder.
Undo restores the previous assignment. Use **Preview images** in the uGUI canvas
to reload the art for layouts that already have references. The editor looks for a `Resources` folder next to
the saved layout, then for `Assets/Resources` at the trusted workspace root.
The field uses the same extensionless path as the build. The preview loads
up to eight images per request and keeps the sprite visible while you resize
its frame. Gradients, filters and other complex SVG features can require the
bundle build to preview their final appearance.

New uGUI Image blocks have **Preserve aspect** enabled. This keeps the
sprite proportional with stretched anchors. Layouts saved with the
option explicitly off keep that setting. For proportional graphics
choose an Image block. RawImage uses its authored rectangle and UVs.
Review submitted layouts and asset files before building.

The operator returns `operations.bundle` for the `ugui` installation
directory above. A mod opens the layout with `GregUguiView.Mount("operations", parent)`
and attaches actions and data after mounting. The bundle preserves supported
built-in components and object links. Project scripts, custom MonoBehaviours
and assets requiring additional packages use the Unity project workflow.
Password and PIN inputs open empty. IMGUI continues to build as C# in the mod DLL.

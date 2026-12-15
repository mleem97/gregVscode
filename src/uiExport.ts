export interface UiLayoutNode {
  type: string;
  name: string;
  text: string;
  value: string;
  className: string;
  style: string;
  attributes: Record<string, string>;
  components: UiComponentNode[];
  children: UiLayoutNode[];
}

export interface UiComponentNode {
  type: string;
  attributes: Record<string, string>;
}

export type UiCodeTarget = "ugui" | "imgui" | "imgui-game";

export function isPortableLayoutText(text: string): boolean {
  if (text.length > 512_000) return false;
  let data: unknown;
  try { data = JSON.parse(text); } catch { return false; }
  if (!data || typeof data !== "object" || Array.isArray(data)) return false;
  const layout = data as Record<string, unknown>;
  if (Object.keys(layout).some(key => !["format", "system", "nodes"].includes(key))
    || layout.format !== "gregui-layout-v1" || (layout.system !== "ugui" && layout.system !== "imgui")
    || !Array.isArray(layout.nodes) || layout.nodes.length > 2_000) return false;
  const allowed = new Set(["type", "name", "text", "value", "className", "style", "attributes", "components", "children"]);
  const stack: Array<{ value: unknown; depth: number }> = layout.nodes.map(value => ({ value, depth: 1 }));
  let count = 0;
  let textSize = 0;
  while (stack.length) {
    const item = stack.pop();
    if (!item || !item.value || typeof item.value !== "object" || Array.isArray(item.value) || item.depth > 64 || ++count > 2_000) return false;
    const node = item.value as Record<string, unknown>;
    if (Object.keys(node).some(key => !allowed.has(key)) || typeof node.type !== "string" || !/^[A-Za-z_][\w.-]*$/.test(node.type)
      || !Array.isArray(node.children) || node.children.length > 2_000) return false;
    textSize += node.type.length;
    for (const key of ["name", "text", "value", "className", "style"]) {
      const value = node[key];
      if (value !== undefined && (typeof value !== "string" || value.length > 4_096)) return false;
      if (typeof value === "string") textSize += value.length + (key === "className" ? "class" : key).length;
    }
    if (node.attributes !== undefined) {
      if (!node.attributes || typeof node.attributes !== "object" || Array.isArray(node.attributes)) return false;
      const attributes = Object.entries(node.attributes as Record<string, unknown>);
      if (attributes.length > 128) return false;
      for (const [key, value] of attributes) {
        if (!/^[A-Za-z_][\w.-]*$/.test(key) || ["name", "text", "value", "class", "style", "data-gregui-components"].includes(key) || typeof value !== "string" || value.length > 4_096) return false;
        textSize += key.length + value.length;
      }
    }
    if (node.components !== undefined) {
      if (!Array.isArray(node.components) || node.components.length > 64) return false;
      if (layout.system === "imgui" && node.components.length > 0) return false;
      for (const componentValue of node.components) {
        if (!componentValue || typeof componentValue !== "object" || Array.isArray(componentValue)) return false;
        const component = componentValue as Record<string, unknown>;
        if (Object.keys(component).some(key => !["type", "attributes"].includes(key))
          || typeof component.type !== "string" || !/^[A-Za-z_][\w.]*$/.test(component.type) || component.type.length > 256) return false;
        textSize += component.type.length;
        const rawComponentAttributes = component.attributes === undefined ? {} : component.attributes;
        if (!rawComponentAttributes || typeof rawComponentAttributes !== "object" || Array.isArray(rawComponentAttributes)) return false;
        const componentAttributes = Object.entries(rawComponentAttributes as Record<string, unknown>);
        if (componentAttributes.length > 128) return false;
        for (const [key, value] of componentAttributes) {
          if (!/^[A-Za-z_][\w.-]*$/.test(key) || typeof value !== "string" || value.length > 4_096) return false;
          textSize += key.length + value.length;
        }
      }
    }
    if (textSize > 256_000) return false;
    for (const child of node.children) stack.push({ value: child, depth: item.depth + 1 });
  }
  return true;
}

const MAX_DEPTH = 64;
const MAX_NODES = 1_000;
const MAX_STRING = 4_096;
const MAX_TOTAL_TEXT = 256_000;
let nodeCount = 0;
let totalText = 0;
const csharpKeywords = new Set([
  "abstract", "as", "base", "bool", "break", "byte", "case", "catch", "char", "checked", "class", "const", "continue", "decimal", "default", "delegate", "do", "double", "else", "enum", "event", "explicit", "extern", "false", "finally", "fixed", "float", "for", "foreach", "goto", "if", "implicit", "in", "int", "interface", "internal", "is", "lock", "long", "namespace", "new", "null", "object", "operator", "out", "override", "params", "private", "protected", "public", "readonly", "ref", "return", "sbyte", "sealed", "short", "sizeof", "stackalloc", "static", "string", "struct", "switch", "this", "throw", "true", "try", "typeof", "uint", "ulong", "unchecked", "unsafe", "ushort", "using", "virtual", "void", "volatile", "while", "async", "await", "var", "yield"
]);

export function normalizeUiTree(value: unknown): UiLayoutNode {
  nodeCount = 0;
  totalText = 0;
  return normalizeNode(value, 0);
}

function normalizeNode(value: unknown, depth: number): UiLayoutNode {
  if (depth > MAX_DEPTH || ++nodeCount > MAX_NODES || !value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("The UI layout exceeds the safe tree limits.");
  }
  const input = value as Record<string, unknown>;
  const take = (key: string): string => {
    const item = input[key];
    if (item === undefined) return "";
    if (typeof item !== "string" || item.length > MAX_STRING) throw new Error(`Invalid layout field: ${key}`);
    totalText += item.length;
    if (totalText > MAX_TOTAL_TEXT) throw new Error("The UI layout text exceeds the 256 KB export limit.");
    return item;
  };
  if (!Array.isArray(input.children)) throw new Error("Every layout node must have a children array.");
  if (input.children.length > MAX_NODES) throw new Error("A layout node has too many child elements.");
  const type = take("type");
  if (!/^[A-Za-z_][\w:.-]*$/.test(type)) throw new Error("Invalid Unity element type.");
  const rawAttributes = input.attributes;
  if (rawAttributes !== undefined && (!rawAttributes || typeof rawAttributes !== "object" || Array.isArray(rawAttributes))) throw new Error("Invalid layout attributes.");
  const attributes: Record<string, string> = Object.create(null) as Record<string, string>;
  for (const [key, value] of Object.entries((rawAttributes || {}) as Record<string, unknown>)) {
    if (Object.keys(attributes).length >= 128 || !/^[A-Za-z_][\w.-]*$/.test(key) || typeof value !== "string" || value.length > MAX_STRING) throw new Error("Invalid layout attribute.");
    attributes[key] = value;
    totalText += key.length + value.length;
    if (totalText > MAX_TOTAL_TEXT) throw new Error("The UI layout text exceeds the 256 KB export limit.");
  }
  return {
    type: type.includes(":") ? type.slice(type.lastIndexOf(":") + 1) : type,
    name: take("name"),
    text: take("text"),
    value: take("value"),
    className: take("className"),
    style: take("style"),
    attributes,
    components: normalizeUiComponents(input.components),
    children: input.children.map(child => normalizeNode(child, depth + 1)),
  };
}

function normalizeUiComponents(value: unknown): UiComponentNode[] {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > 64) throw new Error("Invalid Unity component stack.");
  return value.map(componentValue => {
    if (!componentValue || typeof componentValue !== "object" || Array.isArray(componentValue)) throw new Error("Invalid Unity component.");
    const component = componentValue as Record<string, unknown>;
    if (Object.keys(component).some(key => key !== "type" && key !== "attributes")
      || typeof component.type !== "string" || component.type.length > 256 || !/^[A-Za-z_][\w.]*$/.test(component.type)) throw new Error("Invalid Unity component type.");
    const inputAttributes = component.attributes === undefined ? {} : component.attributes;
    if (!inputAttributes || typeof inputAttributes !== "object" || Array.isArray(inputAttributes)) throw new Error("Invalid Unity component attributes.");
    const attributes: Record<string, string> = Object.create(null) as Record<string, string>;
    for (const [key, value] of Object.entries(inputAttributes as Record<string, unknown>)) {
      if (Object.keys(attributes).length >= 128 || !/^[A-Za-z_][\w.-]*$/.test(key) || typeof value !== "string" || value.length > MAX_STRING) throw new Error("Invalid Unity component attribute.");
      attributes[key] = value;
      totalText += key.length + value.length;
      if (totalText > MAX_TOTAL_TEXT) throw new Error("The UI layout text exceeds the 256 KB export limit.");
    }
    totalText += component.type.length;
    if (totalText > MAX_TOTAL_TEXT) throw new Error("The UI layout text exceeds the 256 KB export limit.");
    return { type: component.type, attributes };
  });
}

function csString(value: string): string {
  return `"${value.replace(/[\\"\u0000-\u001f\u007f-\u009f\u2028\u2029]/g, char => {
    switch (char) {
      case "\\": return "\\\\";
      case '"': return '\\"';
      case "\n": return "\\n";
      case "\r": return "\\r";
      case "\t": return "\\t";
      default: return `\\u${char.charCodeAt(0).toString(16).padStart(4, "0")}`;
    }
  })}"`;
}

function classIdentifier(value: string): string {
  let result = value.replace(/[^A-Za-z0-9_]/g, "_");
  if (!result) return "GregGeneratedScreen";
  if (!/^[A-Za-z_]/.test(result)) result = `Greg${result}`;
  if (csharpKeywords.has(result)) result = `Greg${result}`;
  return result || "GregGeneratedScreen";
}

function controlKey(node: UiLayoutNode, index: number): string {
  const base = classIdentifier(node.name || `${node.type}_${index}`);
  return `${base}_${index}`;
}

function styleNumber(style: string, property: string): string | undefined {
  const match = new RegExp(`(?:^|;)\\s*${property}\\s*:\\s*(-?(?:\\d+(?:\\.\\d*)?|\\.\\d+))(?:px)?\\s*(?:;|$)`, "i").exec(style);
  if (!match) return undefined;
  const value = Number(match[1]);
  return Number.isFinite(value) && Math.abs(value) <= 100_000 ? String(value) : undefined;
}

// Read inline declarations without treating separators inside strings or functions as declarations.
function inlinePaint(style: string): Map<string, string> {
  const paint = new Map<string, string>();
  let declaration = "", quote = "", depth = 0;
  const commit = () => {
    const colon = declaration.indexOf(":");
    if (colon > 0) {
      const key = declaration.slice(0, colon).trim().toLowerCase();
      if (key === "color" || key === "background-color" || key === "font-size") {
        paint.set(key, declaration.slice(colon + 1).trim());
      }
    }
    declaration = "";
  };
  for (let index = 0; index < style.length; index++) {
    const char = style[index];
    if (char === "\\" && index + 1 < style.length) {
      declaration += char + style[++index];
      continue;
    }
    if (quote) {
      declaration += char;
      if (char === quote) quote = "";
      continue;
    }
    if (char === "/" && style[index + 1] === "*") {
      const end = style.indexOf("*/", index + 2);
      if (end === -1) return paint;
      declaration += " ";
      index = end + 1;
      continue;
    }
    if (char === '"' || char === "'") quote = char;
    if (char === "(") depth++;
    if (char === ")") depth--;
    if (char === ";" && depth === 0) commit();
    else declaration += char;
  }
  if (!quote && depth === 0) commit();
  return paint;
}

function solidColor(value: string | undefined): string | undefined {
  if (!value) return undefined;
  if (value.toLowerCase() === "transparent") return "Color.clear";
  if (/^#(?:[\da-f]{3}|[\da-f]{4}|[\da-f]{6}|[\da-f]{8})$/i.test(value)) {
    const digits = value.slice(1);
    const bytes = digits.length <= 4 ? [...digits].map(digit => digit.repeat(2)) : digits.match(/../g)!;
    const channels = bytes.map(byte => Number.parseInt(byte, 16));
    if (channels.length === 3) channels.push(255);
    return `new Color32(${channels.join(", ")})`;
  }
  const match = /^(rgb|rgba)\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})(?:\s*,\s*(\d+(?:\.\d+)?|\.\d+))?\s*\)$/i.exec(value);
  if (!match || (match[1].toLowerCase() === "rgba") !== (match[5] !== undefined)) return undefined;
  const channels = match.slice(2, 5).map(Number);
  const alpha = match[5] === undefined ? 1 : Number(match[5]);
  if (channels.some(channel => channel > 255) || alpha > 1) return undefined;
  return `new Color32(${channels.join(", ")}, ${Math.round(alpha * 255)})`;
}

function paintFontSize(value: string | undefined): number | undefined {
  const match = /^(\d+(?:\.\d+)?|\.\d+)(?:px)?$/i.exec(value ?? "");
  const size = match ? Math.round(Number(match[1])) : 0;
  return size >= 1 && size <= 512 ? size : undefined;
}

function numberSetting(value: string | undefined, fallback: number, minimum = -100_000, maximum = 100_000): string {
  if (value && /^-?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(value)) {
    const parsed = Number(value);
    if (Number.isFinite(parsed) && parsed >= minimum && parsed <= maximum) return `${parsed}f`;
  }
  return `${fallback}f`;
}

function enumSetting(value: string | undefined, allowed: readonly string[], fallback: string): string {
  return value && allowed.includes(value) ? value : fallback;
}

function boolSetting(value: string | undefined, fallback: boolean): string {
  return value === "true" ? "true" : value === "false" ? "false" : String(fallback);
}

function isHorizontal(node: UiLayoutNode): boolean {
  return /(?:^|;)\s*flex-direction\s*:\s*row\s*(?:;|$)/i.test(node.style) || /(?:^|\s)(?:row|horizontal)(?:\s|$)/i.test(node.className);
}

function numericValue(value: string | undefined, minimum: number, maximum: number): number | undefined {
  if (value === undefined || !/^-?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(value)) return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= minimum && parsed <= maximum ? parsed : undefined;
}

function emitUguiRectTransform(lines: string[], node: UiLayoutNode, objectName: string, pad: string): boolean {
  const mode = node.attributes["data-gregui-rect-mode"] === "offsets" ? "offsets" : "position-size";
  const vectors = [
    { property: "anchorMin", x: "data-gregui-anchor-min-x", y: "data-gregui-anchor-min-y", min: -1_000, max: 1_000 },
    { property: "anchorMax", x: "data-gregui-anchor-max-x", y: "data-gregui-anchor-max-y", min: -1_000, max: 1_000 },
    { property: "pivot", x: "data-gregui-pivot-x", y: "data-gregui-pivot-y", min: -1_000, max: 1_000 },
    ...(mode === "offsets" ? [
      { property: "offsetMin", x: "data-gregui-offset-min-x", y: "data-gregui-offset-min-y", min: -100_000, max: 100_000 },
      { property: "offsetMax", x: "data-gregui-offset-max-x", y: "data-gregui-offset-max-y", min: -100_000, max: 100_000 },
    ] : [
      { property: "anchoredPosition", x: "data-gregui-position-x", y: "data-gregui-position-y", min: -100_000, max: 100_000 },
      { property: "sizeDelta", x: "data-gregui-size-width", y: "data-gregui-size-height", min: -100_000, max: 100_000 },
    ]),
  ];
  let emitted = false;
  for (const vector of vectors) {
    const x = numericValue(node.attributes[vector.x], vector.min, vector.max);
    const y = numericValue(node.attributes[vector.y], vector.min, vector.max);
    if (x === undefined && y === undefined) continue;
    const current = `${objectName}.${vector.property}`;
    lines.push(`${pad}${objectName}.${vector.property} = new Vector2(${x === undefined ? `${current}.x` : `${x}f`}, ${y === undefined ? `${current}.y` : `${y}f`});`);
    emitted = true;
  }
  return emitted;
}

function csharpHeader(className: string, namespaces: string[]): string[] {
  return ["using UnityEngine;", ...namespaces, "", `public sealed class ${className} : MonoBehaviour`, "{"];
}

function sourceMetadataComment(node: UiLayoutNode, indentation: string): string | undefined {
  const metadata: Record<string, unknown> = {};
  if (Object.keys(node.attributes).length) metadata.attributes = node.attributes;
  if (node.className) metadata.className = node.className;
  if (node.style) metadata.inlineStyle = node.style;
  if (node.components.length) metadata.components = node.components;
  if (!Object.keys(metadata).length) return undefined;
  const serialized = csharpCommentJson(metadata);
  return `${indentation}// GregUI source metadata (not applied unless mapped below): ${serialized}`;
}

function csharpCommentJson(value: unknown): string {
  return (JSON.stringify(value) ?? "null").replace(/[\u0085\u2028\u2029]/g, char => `\\u${char.charCodeAt(0).toString(16).padStart(4, "0")}`);
}

export function generateUiCode(target: UiCodeTarget, root: UiLayoutNode, requestedName: string): string {
  if (target !== "ugui" && target !== "imgui" && target !== "imgui-game") throw new Error("Unknown Unity UI target.");
  if (target !== "ugui" && containsComponents(root)) throw new Error("Unity component stacks are only supported for uGUI GameObjects.");
  const game = target === "imgui-game";
  const name = `GregGenerated_${classIdentifier(requestedName)}_${target === "ugui" ? "Ugui" : game ? "DataCenterImgui" : "Imgui"}_Screen`;
  const source = target === "ugui" ? generateUgui(root, name) : generateImgui(root, name, game);
  const rootMetadata = sourceMetadataComment(root, "");
  const prefabHelp = target === "ugui" ? "// In Unity Edit Mode, use the component's GregUI > Bake Editable Prefab menu.\n" : "";
  const saveHelp = game ? `// Save as ${name}.cs and call Draw() from your mod's OnGUI().`
    : `// Save this MonoBehaviour as ${name}.cs.`;
  return `${saveHelp}\n${prefabHelp}// Generated layout starter: stylesheet selectors, event/data bindings, assets and system-specific attributes may need manual setup.\n// Original unhandled attributes, classes and inline styles are retained for emitted elements in GregUI source metadata comments.\n${rootMetadata ? `${rootMetadata}\n` : ""}${source}`;
}

function containsComponents(node: UiLayoutNode): boolean {
  return node.components.length > 0 || node.children.some(containsComponents);
}

function componentTypeName(component: UiComponentNode): string {
  const type = component.type;
  const parts = type.split(".");
  if (type.length > 256 || !parts.every(part => /^[A-Za-z_][A-Za-z0-9_]*$/.test(part) && !csharpKeywords.has(part))) {
    throw new Error("Unity component types must be simple or namespace-qualified C# identifiers.");
  }
  return type;
}

function canonicalUguiComponent(component: UiComponentNode): string | undefined {
  const type = component.type;
  const shortName = type.slice(type.lastIndexOf(".") + 1);
  const uiTypes = new Set(["Selectable", "Image", "RawImage", "Text", "Button", "Toggle", "Slider", "Scrollbar", "Dropdown", "InputField", "HorizontalLayoutGroup", "VerticalLayoutGroup", "GridLayoutGroup", "LayoutElement", "ContentSizeFitter", "Mask", "RectMask2D", "AspectRatioFitter", "Shadow", "Outline", "ScrollRect", "GraphicRaycaster", "CanvasScaler"]);
  if (!type.includes(".")) return uiTypes.has(type) || ["Canvas", "CanvasGroup", "RectTransform", "CanvasRenderer"].includes(type) ? type : undefined;
  if (type === `UnityEngine.UI.${shortName}` && uiTypes.has(shortName)) return shortName;
  if (type === `UnityEngine.${shortName}` && ["Canvas", "CanvasGroup", "RectTransform", "CanvasRenderer"].includes(shortName)) return shortName;
  if (["TMPro.TextMeshProUGUI", "TMPro.TMP_InputField", "TMPro.TMP_Dropdown"].includes(type)) return shortName;
  return undefined;
}

function generatedLayoutGroupType(node: UiLayoutNode): string | undefined {
  if (node.type === "GridLayout") return "GridLayoutGroup";
  if (["HorizontalLayout", "HorizontalGroup"].includes(node.type)) return "HorizontalLayoutGroup";
  if (["VisualElement", "Foldout", "GroupBox"].includes(node.type)) return isHorizontal(node) ? "HorizontalLayoutGroup" : "VerticalLayoutGroup";
  if (["Panel", "VerticalLayout", "VerticalGroup"].includes(node.type)) return "VerticalLayoutGroup";
  return undefined;
}

function generatedUguiComponents(node: UiLayoutNode): Set<string> {
  const generated: Record<string, string[]> = Object.assign(Object.create(null), {
    Label: ["Text"], Text: ["Text"], TextMeshProUGUI: ["TextMeshProUGUI"], TMP_InputField: ["Image", "TMP_InputField"], Image: ["Image"], RawImage: ["RawImage"],
    Button: ["Image", "Button"], Toggle: ["Image", "Toggle"], Slider: ["Image", "Slider"],
    Scrollbar: ["Image", "Scrollbar"], Dropdown: ["Image", "Dropdown"], TextField: ["Image", "InputField"], InputField: ["Image", "InputField"],
    ScrollView: ["ScrollRect"], ContentSizeFitter: ["ContentSizeFitter"], LayoutElement: ["LayoutElement"],
    Canvas: ["Canvas", "CanvasScaler", "GraphicRaycaster"], CanvasGroup: ["CanvasGroup"], Mask: ["Mask"], RectMask2D: ["RectMask2D"],
  });
  const builtIns = Object.hasOwn(generated, node.type) ? generated[node.type] : [];
  const layoutGroup = generatedLayoutGroupType(node);
  return new Set(["RectTransform", "CanvasRenderer", ...(builtIns || []), ...(layoutGroup ? [layoutGroup] : [])]);
}

function validateUguiComponentStack(node: UiLayoutNode): void {
  const existing = generatedUguiComponents(node);
  const seen = new Set<string>();
  const layoutGroups = new Set(["HorizontalLayoutGroup", "VerticalLayoutGroup", "GridLayoutGroup"]);
  let stackedLayoutGroup: string | undefined;
  const graphicTypes = new Set(["Image", "RawImage", "Text", "TextMeshProUGUI"]);
  const selectableTypes = new Set(["Selectable", "Button", "Toggle", "Slider", "Scrollbar", "Dropdown", "InputField", "TMP_InputField", "TMP_Dropdown"]);
  let hasSelectable = [...existing].some(type => selectableTypes.has(type));
  let graphicCount = [...existing].filter(type => graphicTypes.has(type)).length;
  for (const component of node.components) {
    componentTypeName(component);
    const canonical = canonicalUguiComponent(component);
    if (canonical && layoutGroups.has(canonical)) {
      if (stackedLayoutGroup && stackedLayoutGroup !== canonical) throw new Error(`A uGUI GameObject cannot have both ${stackedLayoutGroup} and ${canonical}.`);
      stackedLayoutGroup = canonical;
    }
    if (canonical && seen.has(canonical)) throw new Error(`The uGUI component stack repeats ${canonical} on ${node.name || node.type}.`);
    if (canonical) seen.add(canonical);
    if (canonical && existing.has(canonical)) continue;
    if (canonical && selectableTypes.has(canonical)) {
      if (hasSelectable) throw new Error(`The uGUI component stack puts more than one Selectable on ${node.name || node.type}.`);
      hasSelectable = true;
    }
    if (canonical && graphicTypes.has(canonical) && ++graphicCount > 1) {
      throw new Error(`The uGUI component stack puts more than one Graphic on ${node.name || node.type}. Keep only one of Image, RawImage, Text or TextMeshProUGUI per GameObject.`);
    }
  }
}

function emitTmpFont(lines: string[], variable: string, resource: string | undefined, pad: string): void {
  if (resource) {
    lines.push(
      `${pad}var ${variable}Font = Resources.Load<global::TMPro.TMP_FontAsset>(${csString(resource)});`,
      `${pad}if (${variable}Font != null) ${variable}.font = ${variable}Font;`
    );
  }
}

function emitTmpTextOptions(lines: string[], variable: string, properties: Record<string, string>, pad: string): void {
  emitTmpFont(lines, variable, properties.fontResource, pad);
  const alignments = ["Top", "Bottom", "Baseline", "Midline", "Capline"].flatMap(prefix =>
    ["Left", "", "Right", "Justified", "Flush", "GeoAligned"].map(suffix => prefix + suffix));
  alignments.push("Left", "Center", "Right", "Justified", "Flush", "CenterGeoAligned", "Converted");
  const alignment = enumSetting(properties.alignment, alignments, "Left");
  const wrapping = enumSetting(properties.textWrappingMode, ["Normal", "NoWrap", "PreserveWhitespace", "PreserveWhitespaceNoWrap"], "Normal");
  if (properties.alignment !== undefined) lines.push(`${pad}${variable}.alignment = global::TMPro.TextAlignmentOptions.${alignment};`);
  if (properties.textWrappingMode !== undefined) lines.push(`${pad}${variable}.textWrappingMode = global::TMPro.TextWrappingModes.${wrapping};`);
  if (properties.richText !== undefined) lines.push(`${pad}${variable}.richText = ${boolSetting(properties.richText, true)};`);
}

function emitImageSettings(lines: string[], variable: string, attributes: Record<string, string>, pad: string): void {
  if (attributes.spriteResource) lines.push(`${pad}${variable}.sprite = Resources.Load<Sprite>(${csString(attributes.spriteResource)});`);
  const imageTypes = ["Simple", "Sliced", "Tiled", "Filled"];
  const fillMethods = ["Horizontal", "Vertical", "Radial90", "Radial180", "Radial360"];
  const imageType = imageTypes.includes(attributes.type) ? attributes.type : "Simple";
  lines.push(`${pad}${variable}.type = Image.Type.${imageType};`);
  const fillMethod = fillMethods.includes(attributes.fillMethod) ? attributes.fillMethod : "Radial360";
  lines.push(`${pad}${variable}.fillMethod = Image.FillMethod.${fillMethod};`);
  lines.push(`${pad}${variable}.fillAmount = ${numberSetting(attributes.fillAmount, 1, 0, 1)};`);
  const maxOrigin = ["Radial90", "Radial180", "Radial360"].includes(fillMethod) ? 3 : 1;
  lines.push(`${pad}${variable}.fillOrigin = Mathf.RoundToInt(${numberSetting(attributes.fillOrigin, 0, 0, maxOrigin)});`);
  lines.push(`${pad}${variable}.pixelsPerUnitMultiplier = ${numberSetting(attributes.pixelsPerUnitMultiplier, 1, 0.01, 100_000)};`);
  lines.push(`${pad}${variable}.fillClockwise = ${boolSetting(attributes.fillClockwise, true)};`);
  lines.push(`${pad}${variable}.fillCenter = ${boolSetting(attributes.fillCenter, true)};`);
  lines.push(`${pad}${variable}.useSpriteMesh = ${boolSetting(attributes.useSpriteMesh, false)};`);
  const alphaThreshold = numericValue(attributes.alphaHitTestMinimumThreshold, 0, 1);
  if (alphaThreshold !== undefined && alphaThreshold > 0) {
    lines.push(`${pad}try`, `${pad}{`, `${pad}    ${variable}.alphaHitTestMinimumThreshold = ${numberSetting(attributes.alphaHitTestMinimumThreshold, 0, 0, 1)};`, `${pad}}`, `${pad}catch (System.InvalidOperationException)`, `${pad}{`, `${pad}    Debug.LogWarning("Image alpha hit testing needs a readable, non-Crunch sprite texture.", ${variable});`, `${pad}}`);
  }
  const preserveAspect = attributes.preserveAspect?.trim().toLowerCase() !== "false";
  lines.push(`${pad}${variable}.preserveAspect = ${preserveAspect};`);
  lines.push(`${pad}${variable}.raycastTarget = ${boolSetting(attributes.raycastTarget, true)};`);
  if (attributes.color !== undefined) lines.push(`${pad}if (ColorUtility.TryParseHtmlString(${csString(attributes.color)}, out var ${variable}Color)) ${variable}.color = ${variable}Color;`);
}

function emitRawImageSettings(lines: string[], variable: string, attributes: Record<string, string>, pad: string): void {
  if (attributes.textureResource) lines.push(`${pad}${variable}.texture = Resources.Load<Texture>(${csString(attributes.textureResource)});`);
  if (attributes.color !== undefined) lines.push(`${pad}if (ColorUtility.TryParseHtmlString(${csString(attributes.color)}, out var ${variable}Color)) ${variable}.color = ${variable}Color;`);
  if (attributes.raycastTarget === "true" || attributes.raycastTarget === "false") lines.push(`${pad}${variable}.raycastTarget = ${attributes.raycastTarget};`);
}

function emitMaskSettings(lines: string[], variable: string, attributes: Record<string, string>, pad: string): void {
  if (attributes.showMaskGraphic === "true" || attributes.showMaskGraphic === "false") lines.push(`${pad}${variable}.showMaskGraphic = ${attributes.showMaskGraphic};`);
}

function emitRectMask2DSettings(lines: string[], variable: string, attributes: Record<string, string>, pad: string): void {
  const padding = ["paddingLeft", "paddingBottom", "paddingRight", "paddingTop"];
  if (padding.some(property => attributes[property] !== undefined)) {
    const values = padding.map(property => numberSetting(attributes[property], 0, -100_000, 100_000));
    lines.push(`${pad}${variable}.padding = new Vector4(${values.join(", ")});`);
  }
  if (attributes.softnessX !== undefined || attributes.softnessY !== undefined) {
    const x = numberSetting(attributes.softnessX, 0, 0, 100_000), y = numberSetting(attributes.softnessY, 0, 0, 100_000);
    lines.push(`${pad}${variable}.softness = new Vector2Int(Mathf.RoundToInt(${x}), Mathf.RoundToInt(${y}));`);
  }
}

function emitGraphicRaycasterSettings(lines: string[], variable: string, attributes: Record<string, string>, pad: string): void {
  if (attributes.ignoreReversedGraphics === "true" || attributes.ignoreReversedGraphics === "false") lines.push(`${pad}${variable}.ignoreReversedGraphics = ${attributes.ignoreReversedGraphics};`);
  if (["None", "TwoD", "ThreeD", "All"].includes(attributes.blockingObjects)) lines.push(`${pad}${variable}.blockingObjects = GraphicRaycaster.BlockingObjects.${attributes.blockingObjects};`);
  const rawMask = attributes.blockingMask;
  if (rawMask !== undefined && /^-?\d+$/.test(rawMask)) {
    const mask = Number(rawMask);
    if (Number.isSafeInteger(mask) && mask >= -2_147_483_648 && mask <= 2_147_483_647) lines.push(`${pad}${variable}.blockingMask = ${mask};`);
  }
}

function emitUguiComponent(lines: string[], node: UiComponentNode, objectName: string, pad: string, index: number): void {
  const type = componentTypeName(node);
  const kind = canonicalUguiComponent(node);
  if (kind === "RectTransform" || kind === "CanvasRenderer") {
    lines.push(`${pad}// ${type} is already present on this UI GameObject.`);
    return;
  }
  const componentNamespace = kind === "Canvas" || kind === "CanvasGroup" ? "UnityEngine" : "UnityEngine.UI";
  const resolvedType = kind && !type.includes(".") ? `${componentNamespace}.${kind}` : type;
  const componentType = kind ? `global::${resolvedType}` : resolvedType;
  const variable = `${objectName}Component${index}`;
  lines.push(`${pad}// GregUI component metadata: ${csharpCommentJson(node)}`);
  lines.push(`${pad}var ${variable} = ${objectName}.gameObject.AddComponent<${componentType}>();`);
  const setBoolean = (property: string) => {
    const value = node.attributes[property];
    if (value === "true" || value === "false") lines.push(`${pad}${variable}.${property} = ${value};`);
  };
  const setNumber = (property: string, min = -100_000, max = 100_000) => {
    const value = node.attributes[property];
    if (value !== undefined) lines.push(`${pad}${variable}.${property} = ${numberSetting(value, 0, min, max)};`);
  };
  const setInteger = (property: string, min = -100_000, max = 100_000) => {
    const value = node.attributes[property];
    if (value !== undefined) lines.push(`${pad}${variable}.${property} = Mathf.RoundToInt(${numberSetting(value, 0, min, max)});`);
  };
  const setChoice = (property: string, value: string | undefined, values: readonly string[], enumType: string) => {
    if (value && values.includes(value)) lines.push(`${pad}${variable}.${property} = ${enumType}.${value};`);
  };
  const setColor = (property = "color") => {
    const value = node.attributes[property];
    if (value !== undefined) lines.push(`${pad}if (ColorUtility.TryParseHtmlString(${csString(value)}, out var ${variable}${property}Color)) ${variable}.${property} = ${variable}${property}Color;`);
  };
  const setVector2 = (property: string, x: string, y: string) => {
    if (node.attributes[x] !== undefined || node.attributes[y] !== undefined) lines.push(`${pad}${variable}.${property} = new Vector2(${numberSetting(node.attributes[x], 0, -100_000, 100_000)}, ${numberSetting(node.attributes[y], 0, -100_000, 100_000)});`);
  };
  if (kind === "Image") {
    emitImageSettings(lines, variable, node.attributes, pad);
  } else if (kind === "RawImage") {
    emitRawImageSettings(lines, variable, node.attributes, pad);
  }
  else if (kind === "Text" || kind === "TextMeshProUGUI") {
    if (node.attributes.text !== undefined) lines.push(`${pad}${variable}.text = ${csString(node.attributes.text)};`);
    if (kind === "Text") setInteger("fontSize", 1, 512);
    else {
      setNumber("fontSize", 1, 512);
      emitTmpTextOptions(lines, variable, node.attributes, pad);
    }
    setBoolean("raycastTarget"); setColor();
  }
  else if (kind === "CanvasGroup") {
    setNumber("alpha", 0, 1); setBoolean("interactable"); setBoolean("blocksRaycasts"); setBoolean("ignoreParentGroups");
  } else if (kind === "Shadow" || kind === "Outline") {
    setColor("effectColor"); setVector2("effectDistance", "effectDistanceX", "effectDistanceY"); setBoolean("useGraphicAlpha");
  } else if (kind === "Mask") {
    emitMaskSettings(lines, variable, node.attributes, pad);
  } else if (kind === "RectMask2D") {
    emitRectMask2DSettings(lines, variable, node.attributes, pad);
  } else if (kind === "GraphicRaycaster") {
    emitGraphicRaycasterSettings(lines, variable, node.attributes, pad);
  } else if (kind === "LayoutElement") {
    for (const property of ["minWidth", "minHeight", "preferredWidth", "preferredHeight", "flexibleWidth", "flexibleHeight"]) setNumber(property, 0, 100_000);
    setBoolean("ignoreLayout");
  } else if (kind === "ContentSizeFitter") {
    for (const axis of ["horizontalFit", "verticalFit"]) {
      const value = node.attributes[axis];
      if (value === "MinSize" || value === "PreferredSize") lines.push(`${pad}${variable}.${axis} = ContentSizeFitter.FitMode.${value};`);
    }
  } else if (kind === "HorizontalLayoutGroup" || kind === "VerticalLayoutGroup") {
    setNumber("spacing", 0, 100_000);
    for (const property of ["childControlWidth", "childControlHeight", "childForceExpandWidth", "childForceExpandHeight", "childScaleWidth", "childScaleHeight", "reverseArrangement"]) setBoolean(property);
    const padding = ["paddingLeft", "paddingRight", "paddingTop", "paddingBottom"];
    if (padding.some(property => node.attributes[property] !== undefined)) {
      const [left, right, top, bottom] = padding.map(property => `Mathf.RoundToInt(${numberSetting(node.attributes[property], 0, 0, 100_000)})`);
      lines.push(`${pad}${variable}.padding = new RectOffset(${left}, ${right}, ${top}, ${bottom});`);
    }
    setChoice("childAlignment", node.attributes.childAlignment,
      ["UpperLeft", "UpperCenter", "UpperRight", "MiddleLeft", "MiddleCenter", "MiddleRight", "LowerLeft", "LowerCenter", "LowerRight"], "TextAnchor");
  } else if (kind === "GridLayoutGroup") {
    const width = node.attributes.cellWidth, height = node.attributes.cellHeight;
    if (width !== undefined || height !== undefined) lines.push(`${pad}${variable}.cellSize = new Vector2(${numberSetting(width, 100, 0, 100_000)}, ${numberSetting(height, 100, 0, 100_000)});`);
    const spacingX = node.attributes.spacingX, spacingY = node.attributes.spacingY;
    if (spacingX !== undefined || spacingY !== undefined) lines.push(`${pad}${variable}.spacing = new Vector2(${numberSetting(spacingX, 8, 0, 100_000)}, ${numberSetting(spacingY, 8, 0, 100_000)});`);
    setInteger("constraintCount", 1, 1000);
    const constraint = node.attributes.constraint;
    if (constraint === "FixedColumnCount" || constraint === "FixedRowCount" || constraint === "Flexible") lines.push(`${pad}${variable}.constraint = GridLayoutGroup.Constraint.${constraint};`);
  } else if (kind === "AspectRatioFitter") {
    setNumber("aspectRatio", 0, 10_000);
    setChoice("aspectMode", node.attributes.aspectMode, ["None", "WidthControlsHeight", "HeightControlsWidth", "FitInParent", "EnvelopeParent"], "AspectRatioFitter.AspectMode");
  } else if (kind === "ScrollRect") {
    for (const property of ["horizontal", "vertical", "inertia", "movementType"]) {
      if (property === "movementType") setChoice(property, node.attributes[property], ["Unrestricted", "Elastic", "Clamped"], "ScrollRect.MovementType");
      else setBoolean(property);
    }
    setNumber("scrollSensitivity", 0, 100_000);
    setNumber("elasticity", 0, 1_000);
    setNumber("decelerationRate", 0, 1_000);
    for (const axis of ["horizontal", "vertical"]) {
      const visibility = axis + "ScrollbarVisibility";
      setChoice(visibility, node.attributes[visibility], ["Permanent", "AutoHide", "AutoHideAndExpandViewport"], "global::UnityEngine.UI.ScrollRect.ScrollbarVisibility");
      setNumber(axis + "ScrollbarSpacing");
    }
  } else if (kind === "Canvas") {
    setBoolean("pixelPerfect"); setBoolean("overrideSorting");
    setNumber("planeDistance", 0, 100_000); setInteger("sortingOrder", -32_768, 32_767); setInteger("targetDisplay", 0, 7);
    setChoice("renderMode", node.attributes.renderMode, ["ScreenSpaceOverlay", "ScreenSpaceCamera", "WorldSpace"], "RenderMode");
  } else if (kind === "CanvasScaler") {
    setNumber("scaleFactor", 0.01, 100);
    if (node.attributes.referenceResolutionX !== undefined || node.attributes.referenceResolutionY !== undefined) {
      lines.push(`${pad}${variable}.referenceResolution = new Vector2(${numberSetting(node.attributes.referenceResolutionX, 1920, 1, 100_000)}, ${numberSetting(node.attributes.referenceResolutionY, 1080, 1, 100_000)});`);
    }
    setNumber("matchWidthOrHeight", 0, 1); setNumber("referencePixelsPerUnit", 0.01, 100_000);
    setNumber("fallbackScreenDPI", 1, 10_000); setNumber("defaultSpriteDPI", 1, 10_000); setNumber("dynamicPixelsPerUnit", 0.01, 100_000);
    setChoice("uiScaleMode", node.attributes.uiScaleMode, ["ConstantPixelSize", "ScaleWithScreenSize", "ConstantPhysicalSize"], "CanvasScaler.ScaleMode");
    setChoice("screenMatchMode", node.attributes.screenMatchMode, ["MatchWidthOrHeight", "Expand", "Shrink"], "CanvasScaler.ScreenMatchMode");
    setChoice("physicalUnit", node.attributes.physicalUnit, ["Centimeters", "Millimeters", "Inches", "Points", "Picas"], "CanvasScaler.Unit");
  } else if (kind === "Slider") {
    setNumber("minValue", -1_000_000, 1_000_000); setNumber("maxValue", -1_000_000, 1_000_000); setNumber("value", -1_000_000, 1_000_000); setBoolean("wholeNumbers"); setBoolean("interactable");
    setChoice("direction", node.attributes.direction, ["LeftToRight", "RightToLeft", "BottomToTop", "TopToBottom"], "Slider.Direction");
  } else if (kind === "Toggle") {
    setBoolean("isOn"); setBoolean("interactable");
  } else if (kind === "Scrollbar") {
    setNumber("value", 0, 1); setInteger("numberOfSteps", 0, 1000); setBoolean("interactable");
    setNumber("size", 0, 1);
    setChoice("direction", node.attributes.direction, ["LeftToRight", "RightToLeft", "BottomToTop", "TopToBottom"], "Scrollbar.Direction");
  } else if (["Button", "Dropdown", "InputField"].includes(kind || "")) {
    setBoolean("interactable");
  }
  if (kind === "Button" || kind === "Scrollbar" || kind === "ScrollRect") setBoolean("enabled");
}

const uguiLinkTargets: Record<string, ReadonlyArray<readonly [string, string, "Graphic" | "Scrollbar" | "child"]>> = {
  Button: [["targetGraphicRef", "targetGraphic", "Graphic"]],
  Scrollbar: [["targetGraphicRef", "targetGraphic", "Graphic"], ["handleRectRef", "handleRect", "child"]],
  ScrollRect: [["contentRef", "content", "child"], ["viewportRef", "viewport", "child"],
    ["horizontalScrollbarRef", "horizontalScrollbar", "Scrollbar"],
    ["verticalScrollbarRef", "verticalScrollbar", "Scrollbar"]],
};

// Cache a separate style for each configured control and refresh it when the skin style reference changes.
function emitImguiStyle(node: UiLayoutNode, index: number, pad: string, fields: string[], lines: string[], game = false): string {
  const type = node.type.replace(/^GUI(?=[A-Z])/, "");
  const bases = {
    Label: "label", Text: "label", Box: "box", Button: "button", RepeatButton: "button",
    Toggle: "toggle", TextField: "textField", TextArea: "textArea", PasswordField: "textField",
    SelectionGrid: "button", Toolbar: "button", Window: "window",
  };
  if (!Object.hasOwn(bases, type)) return "";
  const base = game && type === "Window" ? "label" : bases[type as keyof typeof bases];

  const style = `_gregStyle${index}`;
  const styleTarget = game ? `nextStyle${index}` : style;
  const updates: string[] = [];
  const a = node.attributes;
  const size = paintFontSize(a.guiFontSize);
  const font = enumSetting(a.guiFontStyle, ["Normal", "Bold", "Italic", "BoldAndItalic"], "");
  const alignment = enumSetting(a.guiAlignment, [
    "UpperLeft", "UpperCenter", "UpperRight", "MiddleLeft", "MiddleCenter", "MiddleRight", "LowerLeft", "LowerCenter", "LowerRight",
  ], "");
  const color = /^#(?:[0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(a.guiTextColor || "") ? solidColor(a.guiTextColor) : undefined;
  if (size !== undefined) updates.push(`${styleTarget}.fontSize = ${size};`);
  if (font) updates.push(`${styleTarget}.fontStyle = FontStyle.${font};`);
  if (alignment) updates.push(`${styleTarget}.alignment = TextAnchor.${alignment};`);
  if (type !== "PasswordField" && (a.guiWordWrap === "true" || a.guiWordWrap === "false")) updates.push(`${styleTarget}.wordWrap = ${a.guiWordWrap};`);
  if (!["TextField", "TextArea", "PasswordField"].includes(type) && (a.guiRichText === "true" || a.guiRichText === "false"))
    updates.push(`${styleTarget}.richText = ${a.guiRichText};`);
  if (color) {
    for (const state of ["normal", "hover", "active", "focused", "onNormal", "onHover", "onActive", "onFocused"])
      updates.push(`${styleTarget}.${state}.textColor = ${color};`);
  }
  if (!updates.length) return "";
  // Unity also looks up <name>left/mid/right for toolbars. Use the configured clone for every segment.
  if (type === "Toolbar" && !game) updates.push(`${styleTarget}.name = "GregUI_StyledToolbar_${index}";`);

  const baseField = `${style}Base`;
  const currentBase = `gregStyleBase${index}`;
  fields.push(`    private GUIStyle ${style};`, `    private GUIStyle ${baseField};`);
  const skinChanged = game ? `${baseField}.Pointer != ${currentBase}.Pointer` : `!object.ReferenceEquals(${baseField}, ${currentBase})`;
  const initialization = game
    ? [`var ${styleTarget} = new GUIStyle();`,
      ...["font", "fontSize", "fontStyle", "alignment", "wordWrap", "richText"].map(property => `${styleTarget}.${property} = ${currentBase}.${property};`),
      ...["normal", "hover", "active", "focused", "onNormal", "onHover", "onActive", "onFocused"].flatMap(state =>
        ["background", "textColor"].map(property => `${styleTarget}.${state}.${property} = ${currentBase}.${state}.${property};`))]
    : [`${style} = new GUIStyle(${currentBase});`];
  lines.push(`${pad}var ${currentBase} = GUI.skin.${base};`,
    `${pad}if (${style} == null || ${skinChanged})`, `${pad}{`,
    ...initialization.map(line => `${pad}    ${line}`), ...updates.map(update => `${pad}    ${update}`),
    ...(game ? [`${pad}    ${style} = ${styleTarget};`] : []), `${pad}    ${baseField} = ${currentBase};`, `${pad}}`);
  return `, ${style}`;
}

function imguiLayoutOptions(node: UiLayoutNode, fields: string[], index: number): string {
  const values: string[] = [];
  for (const axis of ["Width", "Height"] as const) {
    const fixed = numericValue(node.attributes["layout" + axis], 0, 100_000)
      ?? numericValue(styleNumber(node.style, axis.toLowerCase()), 0, 100_000);
    if (fixed !== undefined) {
      values.push(`GUILayout.${axis}(${fixed}f)`);
      continue;
    }
    const min = numericValue(node.attributes["layoutMin" + axis], 0, 100_000);
    const max = numericValue(node.attributes["layoutMax" + axis], 0, 100_000);
    if (min !== undefined) values.push(`GUILayout.Min${axis}(${min}f)`);
    if (max !== undefined) values.push(`GUILayout.Max${axis}(${Math.max(min ?? 0, max)}f)`);
    const expand = node.attributes["layoutExpand" + axis]?.toLowerCase();
    if (expand === "true" || expand === "false") values.push(`GUILayout.Expand${axis}(${expand})`);
  }
  if (!values.length) return "";
  const field = `_options${index}`;
  fields.push(`    private GUILayoutOption[] ${field};`);
  return `, ${field} ??= new GUILayoutOption[] { ${values.join(", ")} }`;
}

function generateImgui(root: UiLayoutNode, className: string, game = false): string {
  const fixedGuiTypes = new Set(["GUIArea", "GUIWindow", "GUILabel", "GUIBox", "GUIButton", "GUIRepeatButton", "GUIToggle", "GUITextField", "GUITextArea", "GUIPasswordField", "GUIHorizontalSlider", "GUIVerticalSlider", "GUIHorizontalScrollbar", "GUIVerticalScrollbar", "GUISelectionGrid", "GUIToolbar"]);
  const fixedAreas = root.children.filter(child => child.type === "GUIArea");
  const containsFixedGui = (node: UiLayoutNode): boolean => fixedGuiTypes.has(node.type) || node.children.some(containsFixedGui);
  if (fixedAreas.length) {
    if (fixedAreas.length !== 1 || root.children.length !== 1) throw new Error("Fixed-position IMGUI layouts require one GUIArea as the only root block.");
    const fixedTypes = new Set(["GUIWindow", "GUILabel", "GUIBox", "GUIButton", "GUIRepeatButton", "GUIToggle", "GUITextField", "GUITextArea", "GUIPasswordField", "GUIHorizontalSlider", "GUIVerticalSlider", "GUIHorizontalScrollbar", "GUIVerticalScrollbar", "GUISelectionGrid", "GUIToolbar"]);
    const validFixedChildren = (parent: UiLayoutNode, insideWindow = false): boolean => parent.children.every(child =>
      fixedTypes.has(child.type) && (child.type === "GUIWindow"
        ? !insideWindow && validFixedChildren(child, true)
        : child.children.length === 0));
    if (!validFixedChildren(fixedAreas[0]!)) {
      throw new Error("A fixed-position GUIArea can contain supported GUI controls and GUIWindow blocks; windows may contain fixed controls only.");
    }
    return generateFixedImgui(fixedAreas[0]!, className, game);
  }
  if (game) throw new Error("Data Center IMGUI export uses a fixed GUIArea. Use Unity IMGUI C# for GUILayout layouts.");
  if (containsFixedGui(root)) throw new Error("Fixed-position GUI blocks require one GUIArea as the only root block and cannot be mixed with GUILayout.");
  const lines = csharpHeader(className, []);
  let id = 0;
  const fields: string[] = [];
  const handlers: string[] = [];
  const emit = (node: UiLayoutNode, depth: number): void => {
    const pad = "    ".repeat(depth);
    const index = ++id;
    const text = node.text || node.name || node.type;
    const metadata = sourceMetadataComment(node, pad);
    if (metadata) lines.push(metadata);
    if (node.type === "Style") return;
    if (["UXML", "VisualTreeAsset", "TemplateContainer"].includes(node.type)) {
      for (const child of node.children) emit(child, depth);
      return;
    }
    if (["VisualElement", "Foldout", "GroupBox", "VerticalGroup", "Panel", "Area"].includes(node.type)) {
      if (node.type === "Area") {
        const width = styleNumber(node.style, "width") ?? "320";
        const height = styleNumber(node.style, "height") ?? "240";
        lines.push(`${pad}GUILayout.BeginArea(new Rect(0f, 0f, ${width}f, ${height}f));`);
        for (const child of node.children) emit(child, depth + 1);
        lines.push(`${pad}GUILayout.EndArea();`);
        return;
      }
      const options = imguiLayoutOptions(node, fields, index);
      lines.push(`${pad}GUILayout.Begin${isHorizontal(node) ? "Horizontal" : "Vertical"}(GUI.skin.box${options});`);
      if (node.type !== "VisualElement" && text) lines.push(`${pad}    GUILayout.Label(${csString(text)});`);
      for (const child of node.children) emit(child, depth + 1);
      lines.push(`${pad}GUILayout.End${isHorizontal(node) ? "Horizontal" : "Vertical"}();`);
      return;
    }
    if (["HorizontalGroup", "HorizontalLayout"].includes(node.type)) {
      lines.push(`${pad}GUILayout.BeginHorizontal(GUI.skin.box${imguiLayoutOptions(node, fields, index)});`);
      for (const child of node.children) emit(child, depth + 1);
      lines.push(`${pad}GUILayout.EndHorizontal();`);
      return;
    }
    const style = emitImguiStyle(node, index, pad, fields, lines);
    const layout = () => imguiLayoutOptions(node, fields, index);
    switch (node.type) {
      case "Label":
      case "Text":
      case "Box":
        lines.push(`${pad}GUILayout.${node.type === "Box" ? "Box" : "Label"}(${csString(text)}${style}${layout()});`);
        break;
      case "Button":
      case "RepeatButton": {
        const handler = node.type === "RepeatButton" ? `OnRepeatButton${index}Held` : `OnButton${index}Clicked`;
        handlers.push(`    private void ${handler}()\n    {\n        // TODO: Add the screen action.\n    }`);
        lines.push(`${pad}if (GUILayout.${node.type}(${csString(text)}${style}${layout()})) ${handler}();`);
        break;
      }
      case "Toggle": {
        const key = controlKey(node, index);
        fields.push(`    private bool _${key} = ${node.value.toLowerCase() === "true" ? "true" : "false"};`);
        lines.push(`${pad}_${key} = GUILayout.Toggle(_${key}, ${csString(text)}${style}${layout()});`);
        break;
      }
      case "TextField": {
        const key = controlKey(node, index);
        fields.push(`    private string _${key} = ${csString(node.value)};`);
        lines.push(`${pad}_${key} = GUILayout.TextField(_${key}${style}${layout()});`);
        break;
      }
      case "TextArea": {
        const key = controlKey(node, index);
        fields.push(`    private string _${key} = ${csString(node.value)};`);
        lines.push(`${pad}_${key} = GUILayout.TextArea(_${key}${style}${layout()});`);
        break;
      }
      case "PasswordField": {
        const key = controlKey(node, index);
        fields.push(`    private string _${key} = ${csString(node.value)};`);
        lines.push(`${pad}_${key} = GUILayout.PasswordField(_${key}, '*'${style}${layout()});`);
        break;
      }
      case "Slider": {
        const key = controlKey(node, index);
        const minimum = numberSetting(node.attributes.minValue, 0, -1_000_000, 1_000_000);
        const maximum = numberSetting(node.attributes.maxValue, 1, -1_000_000, 1_000_000);
        fields.push(`    private float _${key} = ${numberSetting(node.value, 0.5, -1_000_000, 1_000_000)};`);
        lines.push(`${pad}_${key} = GUILayout.HorizontalSlider(_${key}, ${minimum}, ${maximum}${layout()});`);
        break;
      }
      case "HorizontalSlider":
      case "VerticalSlider": {
        const key = controlKey(node, index);
        const minimum = numberSetting(node.attributes.minValue, 0, -1_000_000, 1_000_000);
        const maximum = numberSetting(node.attributes.maxValue, 1, -1_000_000, 1_000_000);
        fields.push(`    private float _${key} = ${numberSetting(node.value, 0.5, -1_000_000, 1_000_000)};`);
        lines.push(`${pad}_${key} = GUILayout.${node.type}(_${key}, ${minimum}, ${maximum}${layout()});`);
        break;
      }
      case "HorizontalScrollbar":
      case "VerticalScrollbar": {
        const key = controlKey(node, index);
        const minimum = numberSetting(node.attributes.minValue, 0, -1_000_000, 1_000_000);
        const maximum = numberSetting(node.attributes.maxValue, 100, -1_000_000, 1_000_000);
        const size = `Mathf.Min(${numberSetting(node.attributes.size, 1, 0, 1_000_000)}, Mathf.Abs(${maximum} - ${minimum}))`;
        const method = node.type;
        fields.push(`    private float _${key} = ${numberSetting(node.value, 0, -1_000_000, 1_000_000)};`);
        lines.push(`${pad}_${key} = GUILayout.${method}(_${key}, ${size}, ${minimum}, ${maximum}${layout()});`);
        break;
      }
      case "Space":
        lines.push(`${pad}GUILayout.Space(${styleNumber(node.style, "height") ?? "8"}f);`);
        break;
      case "FlexibleSpace":
        lines.push(`${pad}GUILayout.FlexibleSpace();`);
        break;
      case "SelectionGrid":
      case "Toolbar": {
        const key = controlKey(node, index);
        const choices = (node.attributes.choices || "Option 1,Option 2").split(",").slice(0, 64).map(choice => csString(choice.trim()));
        const options = `new string[] { ${choices.join(", ")} }`;
        const columns = Math.trunc(numericValue(node.attributes.columns, 1, 64) ?? choices.length);
        const initial = Math.min(choices.length - 1, Math.trunc(numericValue(node.value, 0, 1_000_000) ?? 0));
        fields.push(`    private int _${key} = ${initial};`);
        lines.push(node.type === "Toolbar"
          ? `${pad}_${key} = GUILayout.Toolbar(_${key}, ${options}${style}${layout()});`
          : `${pad}_${key} = GUILayout.SelectionGrid(_${key}, ${options}, ${columns}${style}${layout()});`);
        break;
      }
      case "ScrollView": {
        const key = controlKey(node, index);
        fields.push(`    private Vector2 _${key}Scroll;`);
        const horizontal = boolSetting(node.attributes.alwaysShowHorizontal?.toLowerCase(), false);
        const vertical = boolSetting(node.attributes.alwaysShowVertical?.toLowerCase(), false);
        const scrollbarOptions = horizontal === "true" || vertical === "true" ? `, ${horizontal}, ${vertical}` : "";
        lines.push(`${pad}_${key}Scroll = GUILayout.BeginScrollView(_${key}Scroll${scrollbarOptions}${layout()});`);
        lines.push(`${pad}GUILayout.BeginVertical();`);
        for (const child of node.children) emit(child, depth + 1);
        lines.push(`${pad}GUILayout.EndVertical();`);
        lines.push(`${pad}GUILayout.EndScrollView();`);
        break;
      }
      case "Window": {
        const key = controlKey(node, index);
        fields.push(`    private Rect _${key} = new Rect(24f, 24f, ${styleNumber(node.style, "width") ?? "360"}f, ${styleNumber(node.style, "height") ?? "240"}f);`);
        lines.push(`${pad}_${key} = GUI.Window(GetInstanceID() + ${index}, _${key}, id =>`, `${pad}{`, `${pad}    GUILayout.BeginVertical();`);
        for (const child of node.children) emit(child, depth + 2);
        lines.push(`${pad}    GUILayout.EndVertical();`, `${pad}    GUI.DragWindow();`, `${pad}}, ${csString(text)}${style});`);
        break;
      }
      case "Image":
        lines.push(`${pad}GUILayout.Box(${csString(`[Image: ${text}]`)}${layout()}); // Replace with a texture or custom GUIStyle.`);
        break;
      default:
        lines.push(`${pad}// Unity control ${csString(node.type)} needs a custom IMGUI implementation.`);
        for (const child of node.children) emit(child, depth);
        break;
    }
  };
  lines.push("    private Vector2 _windowScroll;", "", "    private void OnGUI()", "    {", "        _windowScroll = GUILayout.BeginScrollView(_windowScroll);", "        GUILayout.BeginVertical(GUI.skin.box);");
  for (const child of root.children) emit(child, 3);
  lines.push("        GUILayout.EndVertical();", "        GUILayout.EndScrollView();", "    }");
  if (fields.length) lines.splice(5, 0, ...fields, "");
  lines.push(...handlers, "}", "");
  return lines.join("\n");
}

function generateFixedImgui(area: UiLayoutNode, className: string, game: boolean): string {
  const rangeTypes = ["GUIHorizontalSlider", "GUIVerticalSlider", "GUIHorizontalScrollbar", "GUIVerticalScrollbar"];
  const gameWindows = game && area.children.some(node => node.type === "GUIWindow");
  const controls = gameWindows ? area.children.flatMap(node => node.type === "GUIWindow" ? node.children : [node]) : area.children;
  const gameRanges = game && controls.some(node => rangeTypes.includes(node.type));
  const textControls = ["GUITextField", "GUITextArea", "GUIPasswordField"];
  const gameText = game && controls.some(node => textControls.includes(node.type));
  const gameInput = gameWindows || gameRanges || gameText || game && controls.some(node => ["GUIButton", "GUIRepeatButton", "GUIToggle", "GUISelectionGrid", "GUIToolbar"].includes(node.type));
  const gameUsings = gameInput ? ["using UnityEngine.InputSystem;"] : [];
  if (gameText) gameUsings.push("using Il2CppInterop.Runtime;");
  const lines = game ? ["using UnityEngine;", ...gameUsings, "", `public sealed class ${className}${gameText ? " : System.IDisposable" : ""}`, "{"] : csharpHeader(className, []);
  const gameBlocks = new Set(["GUIArea", "GUIWindow", "GUILabel", "GUIBox", "GUIButton", "GUIRepeatButton", "GUIToggle", "GUISelectionGrid", "GUIToolbar", ...textControls, ...rangeTypes]);
  let gameChoices = false;
  const fields: string[] = [];
  const handlers: string[] = [];
  let id = 0;
  const rect = (node: UiLayoutNode): string => {
    const x = numberSetting(node.attributes.x, node.type === "GUIArea" ? 0 : 24, -100_000, 100_000);
    const y = numberSetting(node.attributes.y, node.type === "GUIArea" ? 0 : 24, -100_000, 100_000);
    const width = numberSetting(node.attributes.width, node.type === "GUIArea" ? 1280 : node.type === "GUIWindow" ? 360 : 220, node.type === "GUIArea" ? 1 : 0, 100_000);
    const height = numberSetting(node.attributes.height, node.type === "GUIArea" ? 720 : node.type === "GUIWindow" ? 240 : 36, node.type === "GUIArea" ? 1 : 0, 100_000);
    return `new Rect(${x}, ${y}, ${width}, ${height})`;
  };
  const emit = (node: UiLayoutNode, depth: number): void => {
    const pad = "    ".repeat(depth);
    const index = ++id;
    if (game && !gameBlocks.has(node.type)) throw new Error(`${node.type} is unavailable in this Data Center IMGUI export. Use Unity IMGUI C# or choose a supported game block.`);
    const text = node.text || node.name || node.type;
    const gamePassword = game && (node.type === "GUIPasswordField" ||
      textControls.includes(node.type) && node.attributes.password?.trim().toLowerCase() === "true");
    const metadata = gamePassword ? undefined : sourceMetadataComment(node, pad);
    if (metadata) lines.push(metadata);
    if (node.type === "GUIArea") {
      lines.push(`${pad}GUI.BeginGroup(${gameInput ? "area" : rect(node)});`);
      lines.push(`${pad}try`, `${pad}{`);
      for (const child of node.children) emit(child, depth + 1);
      lines.push(`${pad}}`, `${pad}finally`, `${pad}{`, `${pad}    GUI.EndGroup();`, `${pad}}`);
      return;
    }
    const style = emitImguiStyle(node, index, pad, fields, lines, game);
    if (node.type === "GUIWindow") {
      const windowField = `_${controlKey(node, index)}WindowRect`;
      const position = rect(node);
      fields.push(`    private Rect ${windowField} = ${position};`);
      if (game) {
        const content = `windowContent${index}`;
        fields.push(`    public Rect ${controlKey(node, index)}Bounds => ${windowField};`);
        lines.push(
          `${pad}${windowField} = DrawWindow(${windowField}, ${index * 65}, ${csString(text)}${style});`,
          `${pad}Rect ${content} = WindowContent(${windowField});`,
          `${pad}if (${content}.width > 0f && ${content}.height > 0f)`, `${pad}{`,
          `${pad}    Vector2 previousPointer${index} = _pointer;`,
          `${pad}    Rect previousBounds${index} = _pointerBounds;`,
          `${pad}    GUI.BeginGroup(${content});`,
          `${pad}    try`, `${pad}    {`,
          `${pad}        EnterWindowContent(${content});`,
        );
        for (const child of node.children) emit(child, depth + 2);
        lines.push(`${pad}    }`, `${pad}    finally`, `${pad}    {`,
          `${pad}        _pointer = previousPointer${index};`,
          `${pad}        _pointerBounds = previousBounds${index};`,
          `${pad}        GUI.EndGroup();`,
          `${pad}    }`, `${pad}}`);
        return;
      }
      lines.push(`${pad}int windowId${index} = GUIUtility.GetControlID(FocusType.Passive);`);
      lines.push(`${pad}${windowField} = GUI.Window(windowId${index}, ${windowField}, windowId =>`, `${pad}{`);
      lines.push(`${pad}    GUI.BeginGroup(new Rect(0f, 24f, ${numberSetting(node.attributes.width, 360, 0, 100_000)}, Mathf.Max(0f, ${numberSetting(node.attributes.height, 240, 0, 100_000)} - 24f)));`, `${pad}    try`, `${pad}    {`);
      for (const child of node.children) emit(child, depth + 1);
      lines.push(`${pad}    }`, `${pad}    finally`, `${pad}    {`, `${pad}        GUI.EndGroup();`, `${pad}    }`);
      lines.push(`${pad}    GUI.DragWindow(new Rect(0f, 0f, 100000f, 24f));`, `${pad}}, ${csString(text)}${style});`);
      return;
    }
    const key = controlKey(node, index);
    const position = rect(node);
    const range = (name: string, fallback: number) => numberSetting(node.attributes[name], fallback, -1_000_000, 1_000_000);
    switch (node.type) {
      case "GUILabel": case "GUIBox":
        lines.push(`${pad}GUI.${node.type === "GUIBox" ? "Box" : "Label"}(${position}, ${csString(text)}${style});`);
        break;
      case "GUIButton": case "GUIRepeatButton": {
        const repeat = node.type === "GUIRepeatButton";
        const handler = repeat ? `OnRepeatButton${index}Held` : `OnButton${index}Clicked`;
        handlers.push(`    private void ${handler}()\n    {\n        // TODO: Add the screen action.\n    }`);
        const native = `GUI.${repeat ? "RepeatButton" : "Button"}(${position}, ${csString(text)}${style})`;
        if (game) {
          lines.push(`${pad}if (AcceptPointer(${position}, ${index * 65}${repeat ? ", repeat: true" : ""})) ${handler}();`,
            `${pad}DrawControl(${position}, ${index * 65}, ${csString(text)}, false, ${style ? style.slice(2) : "GUI.skin.button"});`);
        } else lines.push(`${pad}if (${native}) ${handler}();`);
        break;
      }
      case "GUIToggle":
        fields.push(`    private bool _${key} = ${node.value.toLowerCase() === "true" ? "true" : "false"};`);
        if (game) {
          lines.push(`${pad}if (AcceptPointer(${position}, ${index * 65})) _${key} = !_${key};`);
          lines.push(`${pad}DrawControl(${position}, ${index * 65}, ${csString(text)}, _${key}, ${style ? style.slice(2) : "GUI.skin.toggle"});`);
        } else lines.push(`${pad}_${key} = GUI.Toggle(${position}, _${key}, ${csString(text)}${style});`);
        break;
      case "GUITextField": case "GUITextArea": case "GUIPasswordField": {
        if (game) {
          const limit = Math.trunc(numericValue(node.attributes.maxLength, 1, 4096) ?? 256);
          const mode = gamePassword ? ", TextMode.Password" : node.type === "GUITextArea" ? ", TextMode.Multiline" : "";
          const wrap = !gamePassword && node.type === "GUITextArea" && node.attributes.guiWordWrap === "true" ? ", true" : "";
          const value = gamePassword ? "string.Empty" : csString(node.value);
          fields.push(`    private readonly TextEntry _${key} = new TextEntry(${value}, ${limit}${mode}${wrap});`,
            `    public string ${key}Value { get => _${key}.Value; set => _${key}.SetValue(value); }`);
          lines.push(`${pad}DrawTextField(${position}, ${index * 65}, _${key}, ${style ? style.slice(2) : "GUI.skin.textField"});`);
          break;
        }
        fields.push(`    private string _${key} = ${csString(node.value)};`);
        const method = node.type === "GUITextField" ? "TextField" : node.type === "GUITextArea" ? "TextArea" : "PasswordField";
        const maxLength = numericValue(node.attributes.maxLength, 1, 4096);
        const mask = method === "PasswordField" ? ", '*'" : "";
        const args = `${position}, _${key}${mask}${maxLength === undefined ? "" : `, ${Math.trunc(maxLength)}`}`;
        lines.push(`${pad}_${key} = GUI.${method}(${args}${style});`);
        break;
      }
      case "GUIHorizontalSlider": case "GUIVerticalSlider": case "GUIHorizontalScrollbar": case "GUIVerticalScrollbar": {
        if (game) {
          const vertical = node.type.startsWith("GUIVertical");
          const scrollbar = node.type.endsWith("Scrollbar");
          const min = numericValue(node.attributes.minValue, -1_000_000, 1_000_000) ?? 0;
          const max = numericValue(node.attributes.maxValue, -1_000_000, 1_000_000) ?? 100;
          const span = Math.abs(max - min);
          const thumb = scrollbar ? Math.min(span, numericValue(node.attributes.size, 0, 1_000_000) ?? 12) : 0;
          const low = Math.min(min, max);
          const high = thumb === span ? low : Math.max(low, Math.max(min, max) - thumb);
          const descending = vertical ? min <= max : min > max;
          const from = descending ? high : low, to = descending ? low : high;
          const initial = Math.min(high, Math.max(low, numericValue(node.value, -1_000_000, 1_000_000) ?? 50));
          const portion = scrollbar ? span > 0 ? thumb / span : 1 : 0;
          fields.push(`    private float _${key} = ${initial}f;`,
            `    public float ${key}Value { get => _${key}; set => _${key} = float.IsNaN(value) ? ${initial}f : Mathf.Clamp(value, ${low}f, ${high}f); }`);
          lines.push(`${pad}_${key} = DrawRange(${position}, _${key}, ${from}f, ${to}f, ${index * 65}, ${vertical}, ${scrollbar}, ${portion}f);`);
          break;
        }
        const minimum = range("minValue", 0), maximum = range("maxValue", 100);
        fields.push(`    private float _${key} = ${numberSetting(node.value, 50, -1_000_000, 1_000_000)};`);
        if (node.type.endsWith("Scrollbar")) {
          const size = `Mathf.Min(${numberSetting(node.attributes.size, 12, 0, 1_000_000)}, Mathf.Abs(${maximum} - ${minimum}))`;
          const endpoints = node.type === "GUIVerticalScrollbar" ? `${maximum}, ${minimum}` : `${minimum}, ${maximum}`;
          lines.push(`${pad}_${key} = GUI.${node.type.slice(3)}(${position}, _${key}, ${size}, ${endpoints});`);
        } else {
          const endpoints = node.type === "GUIVerticalSlider" ? `${maximum}, ${minimum}` : `${minimum}, ${maximum}`;
          lines.push(`${pad}_${key} = GUI.${node.type.slice(3)}(${position}, _${key}, ${endpoints});`);
        }
        break;
      }
      case "GUISelectionGrid": case "GUIToolbar": {
        const choices = (node.attributes.choices || "Option 1,Option 2,Option 3").split(",").slice(0, 64).map(choice => csString(choice.trim()));
        const selected = Math.max(0, Math.min(Math.max(0, choices.length - 1), Math.trunc(numericValue(node.value, 0, 1_000_000) ?? 0)));
        fields.push(`    private int _${key} = ${selected};`);
        const options = `new string[] { ${choices.join(", ")} }`;
        const columns = Math.trunc(numericValue(node.attributes.columns, 1, 64) ?? 3);
        if (game) {
          gameChoices = true;
          fields.push(`    private static readonly string[] Choices${index} = ${options};`);
          const gameColumns = node.type === "GUIToolbar" ? choices.length : columns;
          lines.push(`${pad}_${key} = DrawChoices(${position}, _${key}, Choices${index}, ${gameColumns}, ${index * 65}${style});`);
          break;
        }
        lines.push(node.type === "GUIToolbar"
          ? `${pad}_${key} = GUI.Toolbar(${position}, _${key}, ${options}${style});`
          : `${pad}_${key} = GUI.SelectionGrid(${position}, _${key}, ${options}, ${columns}${style});`);
        break;
      }
      default:
        lines.push(`${pad}// Unsupported fixed-position IMGUI block ${csString(node.type)}.`);
    }
  };
  const designWidth = numberSetting(area.attributes.width, 1280, 1, 100_000);
  const designHeight = numberSetting(area.attributes.height, 720, 1, 100_000);
  lines.push(
    game ? "    public void Draw()" : "    private void OnGUI()", "    {",
    ...(gameText ? ["        if (_disposed) return;"] : []),
    "        Matrix4x4 previousMatrix = GUI.matrix;",
    `        float designScale = Mathf.Min(Screen.width / ${designWidth}, Screen.height / ${designHeight});`,
    `        Vector3 viewportOffset = new Vector3((Screen.width - ${designWidth} * designScale) * 0.5f, (Screen.height - ${designHeight} * designScale) * 0.5f, 0f);`,
    ...(gameInput ? [`        Rect area = ${rect(area)};`, "        SamplePointer(area, designScale, viewportOffset);"] : []),
    ...(gameText ? ["        UpdateKeyboard();"] : []),
    "        GUI.matrix = Matrix4x4.TRS(viewportOffset, Quaternion.identity, new Vector3(designScale, designScale, 1f));",
    "        try", "        {",
  );
  emit(area, 3);
  if (gameText) lines.push("            CommitTextPointer();");
  lines.push("        }", "        finally", "        {", "            GUI.matrix = previousMatrix;", "        }", "    }");
  if (gameInput) fields.push(
    "    private Vector2 _pointer;",
    "    private Rect _pointerBounds;",
    "    private int _pointerFrame = -1;",
    "    private int _pressed = -1;",
    "    private bool _acceptPointer, _down, _up, _held;",
  );
  if (gameWindows) fields.push("    private const float WindowHeader = 24f;", "    private Vector2 _windowGrabOffset;");
  if (gameRanges) fields.push("    private float _rangeGrabOffset;");
  if (fields.length) lines.splice(gameUsings.length + 4, 0, ...fields, "");
  if (gameInput) lines.push(
    "",
    "    public void ResetInput()",
    "    {",
    "        _pressed = -1;",
    "        _acceptPointer = false;",
    ...(gameText ? ["        ReleaseTextFocus();"] : []),
    "    }",
    "",
    "    private void SamplePointer(Rect area, float scale, Vector3 offset)",
    "    {",
    "        int frame = Time.frameCount;",
    "        _acceptPointer = Event.current.type == EventType.Repaint && _pointerFrame != frame;",
    "        if (!_acceptPointer) return;",
    "        if (frame != _pointerFrame + 1) _pressed = -1;",
    "        _pointerFrame = frame;",
    "        _down = false;",
    "        var mouse = Mouse.current;",
    "        _acceptPointer = Application.isFocused && GUI.enabled && mouse != null && scale > 0;",
    "        if (!_acceptPointer) { _pressed = -1; return; }",
    "        _down = mouse.leftButton.wasPressedThisFrame;",
    "        _up = mouse.leftButton.wasReleasedThisFrame;",
    "        _held = mouse.leftButton.isPressed;",
    "        if (_down || (!_held && !_up)) _pressed = -1;",
    "        if (_down && _up) { _acceptPointer = false; return; }",
    "        Vector2 position = mouse.position.ReadValue();",
    "        _pointer = new Vector2((position.x - offset.x) / scale - area.x, (Screen.height - position.y - offset.y) / scale - area.y);",
    "        _pointerBounds = new Rect(0f, 0f, area.width, area.height);",
    "    }",
    "",
    "    private bool AcceptPointer(Rect rect, int id, bool repeat = false)",
    "    {",
    "        if (!_acceptPointer) return false;",
    "        bool inside = _pointerBounds.Contains(_pointer) && rect.Contains(_pointer);",
    "        if (_down)",
    "        {",
    "            // Later controls are drawn in front of earlier controls.",
    "            if (inside) _pressed = id;",
    "            return false;",
    "        }",
    "        if (_pressed != id) return false;",
    "        if (repeat) return _held && inside;",
    "        if (!_up) return false;",
    "        _pressed = -1;",
    "        return inside;",
    "    }",
    "",
    "    private void DrawControl(Rect rect, int id, string label, bool selected, GUIStyle style)",
    "    {",
    "        if (Event.current.type != EventType.Repaint) return;",
    "        bool hover = GUI.enabled && Application.isFocused && rect.Contains(Event.current.mousePosition);",
    "        style.Draw(rect, new GUIContent(label), hover, _pressed == id, selected, false);",
    "    }",
  );
  if (gameText) lines.push(fixedGameTextMembers);
  if (gameWindows) lines.push(
    "",
    "    private Rect DrawWindow(Rect bounds, int id, string title, GUIStyle titleStyle = null)",
    "    {",
    "        if (bounds.width <= 0f || bounds.height <= 0f) return bounds;",
    "        float header = Mathf.Min(WindowHeader, bounds.height);",
    "        if (_acceptPointer)",
    "        {",
    "            if (_down && _pointerBounds.Contains(_pointer) && bounds.Contains(_pointer))",
    "            {",
    "                if (_pointer.y < bounds.y + header)",
    "                {",
    "                    _pressed = id;",
    "                    _windowGrabOffset = _pointer - bounds.position;",
    "                }",
    "                else _pressed = id + 1;",
    "            }",
    "            else if (!_down && _pressed == id && (_held || _up))",
    "            {",
    "                Vector2 target = _pointer - _windowGrabOffset;",
    "                bounds.x = Mathf.Clamp(target.x, _pointerBounds.xMin, Mathf.Max(_pointerBounds.xMin, _pointerBounds.xMax - bounds.width));",
    "                bounds.y = Mathf.Clamp(target.y, _pointerBounds.yMin, Mathf.Max(_pointerBounds.yMin, _pointerBounds.yMax - bounds.height));",
    "                if (_up) _pressed = -1;",
    "            }",
    "            else if (_up && _pressed == id + 1) _pressed = -1;",
    "        }",
    "        if (Event.current.type == EventType.Repaint)",
    "        {",
    "            GUI.skin.window.Draw(bounds, GUIContent.none, false, false, false, false);",
    "            var caption = new Rect(bounds.x + 8f, bounds.y + 2f, Mathf.Max(0f, bounds.width - 16f), Mathf.Max(0f, header - 2f));",
    "            (titleStyle ?? GUI.skin.label).Draw(caption, new GUIContent(title), false, false, false, false);",
    "        }",
    "        return bounds;",
    "    }",
    "",
    "    private static Rect WindowContent(Rect bounds)",
    "    {",
    "        float header = Mathf.Min(WindowHeader, bounds.height);",
    "        return new Rect(bounds.x, bounds.y + header, bounds.width, bounds.height - header);",
    "    }",
    "",
    "    private void EnterWindowContent(Rect content)",
    "    {",
    "        float left = Mathf.Max(content.xMin, _pointerBounds.xMin);",
    "        float top = Mathf.Max(content.yMin, _pointerBounds.yMin);",
    "        float right = Mathf.Min(content.xMax, _pointerBounds.xMax);",
    "        float bottom = Mathf.Min(content.yMax, _pointerBounds.yMax);",
    "        _pointer -= content.position;",
    "        _pointerBounds = new Rect(left - content.x, top - content.y, Mathf.Max(0f, right - left), Mathf.Max(0f, bottom - top));",
    "    }",
  );
  if (gameRanges) lines.push(
    "",
    "    private float DrawRange(Rect rect, float value, float start, float end, int id, bool vertical, bool scrollbar, float thumbPortion)",
    "    {",
    "        if (rect.width <= 0f || rect.height <= 0f) return value;",
    "        float length = vertical ? rect.height : rect.width;",
    "        float thumbLength = Mathf.Clamp(length * thumbPortion, Mathf.Min(12f, length), length);",
    "        float travel = length - thumbLength;",
    "        float pointer = vertical ? _pointer.y - rect.y : _pointer.x - rect.x;",
    "        float offset = Mathf.InverseLerp(start, end, value) * travel;",
    "        if (_acceptPointer)",
    "        {",
    "            if (_down && _pointerBounds.Contains(_pointer) && rect.Contains(_pointer))",
    "            {",
    "                _pressed = id;",
    "                _rangeGrabOffset = pointer >= offset && pointer < offset + thumbLength ? pointer - offset : thumbLength * 0.5f;",
    "            }",
    "            else if (!_down && _pressed == id && (_held || _up))",
    "            {",
    "                if (travel > 0f && start != end)",
    "                {",
    "                    offset = Mathf.Clamp(pointer - _rangeGrabOffset, 0f, travel);",
    "                    value = Mathf.Lerp(start, end, offset / travel);",
    "                }",
    "                if (_up) _pressed = -1;",
    "            }",
    "        }",
    "        if (Event.current.type == EventType.Repaint)",
    "        {",
    "            var skin = GUI.skin;",
    "            GUIStyle track = scrollbar ? (vertical ? skin.verticalScrollbar : skin.horizontalScrollbar)",
    "                : (vertical ? skin.verticalSlider : skin.horizontalSlider);",
    "            GUIStyle thumb = scrollbar ? (vertical ? skin.verticalScrollbarThumb : skin.horizontalScrollbarThumb)",
    "                : (vertical ? skin.verticalSliderThumb : skin.horizontalSliderThumb);",
    "            var thumbRect = vertical ? new Rect(rect.x, rect.y + offset, rect.width, thumbLength)",
    "                : new Rect(rect.x + offset, rect.y, thumbLength, rect.height);",
    "            bool hover = GUI.enabled && Application.isFocused && rect.Contains(Event.current.mousePosition);",
    "            track.Draw(rect, GUIContent.none, hover, false, false, false);",
    "            thumb.Draw(thumbRect, GUIContent.none, hover, _pressed == id, false, false);",
    "        }",
    "        return value;",
    "    }",
  );
  if (gameChoices) lines.push(
    "",
    "    private int DrawChoices(Rect bounds, int selected, string[] choices, int columns, int firstId, GUIStyle style = null)",
    "    {",
    "        int rows = (choices.Length + columns - 1) / columns;",
    "        float cellWidth = bounds.width / columns;",
    "        float cellHeight = bounds.height / rows;",
    "        GUIStyle cellStyle = style ?? GUI.skin.button;",
    "        for (int index = 0; index < choices.Length; index++)",
    "        {",
    "            var cell = new Rect(bounds.x + index % columns * cellWidth, bounds.y + index / columns * cellHeight, cellWidth, cellHeight);",
    "            if (AcceptPointer(cell, firstId + index)) selected = index;",
    "            DrawControl(cell, firstId + index, choices[index], selected == index, cellStyle);",
    "        }",
    "        return selected;",
    "    }",
  );
  lines.push(...handlers, "}", "");
  return lines.join("\n");
}

const fixedGameTextMembers = `
    private TextEntry _focusedText, _textPointerTarget;
    private int _textPointerId, _textPointerCaret, _textPointerRow;
    private Vector2 _textPointerPosition;
    private Keyboard _textKeyboard;
    private Il2CppSystem.Action<char> _textListener;
    private readonly System.Text.StringBuilder _queuedText = new System.Text.StringBuilder();
    private bool _disposed;
    private char _pendingHighSurrogate;
    private int _textFrame = -1;

    public bool HasKeyboardFocus => _focusedText != null;

    public void Dispose()
    {
        _disposed = true;
        ResetInput();
    }

    private void FocusText(TextEntry entry, int caret, int row)
    {
        ReleaseTextFocus();
        var keyboard = Keyboard.current;
        if (keyboard == null || keyboard.escapeKey.wasPressedThisFrame || keyboard.tabKey.wasPressedThisFrame) return;
        _textListener ??= DelegateSupport.ConvertDelegate<Il2CppSystem.Action<char>>((System.Action<char>)ReceiveText);
        keyboard.add_onTextInput(_textListener);
        _textKeyboard = keyboard;
        _focusedText = entry;
        entry.Caret = entry.Anchor = caret;
        entry.CaretRow = row;
        entry.PreferredX = -1f;
    }

    private void ReleaseTextFocus()
    {
        var keyboard = _textKeyboard;
        _focusedText = null;
        _queuedText.Clear();
        _pendingHighSurrogate = '\\0';
        if (keyboard != null) keyboard.remove_onTextInput(_textListener);
        _textKeyboard = null;
    }

    private void UpdateKeyboard()
    {
        if (Event.current.type != EventType.Repaint || _textFrame == Time.frameCount) return;
        int previousFrame = _textFrame;
        _textFrame = Time.frameCount;
        var entry = _focusedText;
        if (entry == null) return;
        var keyboard = Keyboard.current;
        if (!Application.isFocused || !GUI.enabled || _textFrame - previousFrame > 1 || keyboard == null ||
            keyboard.Pointer != _textKeyboard.Pointer || (_pointerFrame == _textFrame && _down) ||
            keyboard.escapeKey.wasPressedThisFrame || keyboard.tabKey.wasPressedThisFrame)
        {
            ReleaseTextFocus();
            return;
        }
        bool multiline = entry.Mode == TextMode.Multiline;
        bool enter = keyboard.enterKey.wasPressedThisFrame || keyboard.numpadEnterKey.wasPressedThisFrame;
        if (enter && !multiline)
        {
            ReleaseTextFocus();
            return;
        }
        bool command = (keyboard.leftCtrlKey.isPressed || keyboard.rightCtrlKey.isPressed ||
            keyboard.leftMetaKey.isPressed || keyboard.rightMetaKey.isPressed) &&
            !keyboard.leftAltKey.isPressed && !keyboard.rightAltKey.isPressed;
        if (command && TryTextShortcut(entry, keyboard))
        {
            ClearQueuedText();
            return;
        }

        bool extend = keyboard.leftShiftKey.isPressed || keyboard.rightShiftKey.isPressed;
        bool up = multiline && keyboard.upArrowKey.wasPressedThisFrame;
        bool down = multiline && keyboard.downArrowKey.wasPressedThisFrame;
        if (up || down)
        {
            MoveTextLine(entry, up);
            if (!extend) entry.Anchor = entry.Caret;
            _pendingHighSurrogate = '\\0';
        }
        else if (keyboard.homeKey.wasPressedThisFrame || keyboard.endKey.wasPressedThisFrame)
        {
            RefreshTextRows(entry);
            int row = TextRowAt(entry);
            var bounds = entry.Rows[row];
            MoveCaret(entry, keyboard.homeKey.wasPressedThisFrame ? bounds.Start : bounds.End, extend, row);
        }
        else if (keyboard.leftArrowKey.wasPressedThisFrame)
            MoveCaret(entry, !extend && entry.HasSelection ? entry.SelectionStart : PreviousTextIndex(entry.Value, entry.Caret), extend);
        else if (keyboard.rightArrowKey.wasPressedThisFrame)
            MoveCaret(entry, !extend && entry.HasSelection ? entry.SelectionEnd : NextTextIndex(entry.Value, entry.Caret), extend);
        else if (keyboard.backspaceKey.wasPressedThisFrame || keyboard.deleteKey.wasPressedThisFrame)
        {
            if (!entry.HasSelection)
                entry.Anchor = keyboard.backspaceKey.wasPressedThisFrame
                    ? PreviousTextIndex(entry.Value, entry.Caret) : NextTextIndex(entry.Value, entry.Caret);
            ReplaceSelection(entry, string.Empty);
            _pendingHighSurrogate = '\\0';
        }
        for (int index = 0; index < _queuedText.Length; index++) InsertText(entry, _queuedText[index]);
        _queuedText.Clear();
        if (enter) InsertText(entry, "\\n");
    }

    private static bool TryTextShortcut(TextEntry entry, Keyboard keyboard)
    {
        if (keyboard.aKey.wasPressedThisFrame)
        {
            entry.Anchor = 0;
            entry.Caret = entry.Value.Length;
            entry.CaretRow = -1;
            entry.PreferredX = -1f;
            return true;
        }

        bool cut = keyboard.xKey.wasPressedThisFrame;
        if (cut || keyboard.cKey.wasPressedThisFrame)
        {
            if (entry.Mode == TextMode.Password || !entry.HasSelection) return true;
            try
            {
                GUIUtility.systemCopyBuffer = entry.Value.Substring(entry.SelectionStart, entry.SelectionEnd - entry.SelectionStart);
            }
            catch (System.Exception) { return true; }
            if (cut) ReplaceSelection(entry, string.Empty);
            return true;
        }
        if (!keyboard.vKey.wasPressedThisFrame) return false;
        string clipboard;
        try { clipboard = GUIUtility.systemCopyBuffer; }
        catch (System.Exception) { return true; }
        int room = entry.Limit - entry.Value.Length + entry.SelectionEnd - entry.SelectionStart;
        string text = NormalizeText(clipboard, room, entry.Mode, 65_536);
        if (text.Length != 0) ReplaceSelection(entry, text);
        return true;
    }

    private void ClearQueuedText()
    {
        _queuedText.Clear();
        _pendingHighSurrogate = '\\0';
    }

    private void MoveCaret(TextEntry entry, int index, bool extend, int row = -1)
    {
        entry.Caret = index;
        if (!extend) entry.Anchor = index;
        entry.CaretRow = row;
        entry.PreferredX = -1f;
        _pendingHighSurrogate = '\\0';
    }

    private void ReceiveText(char character)
    {
        var entry = _focusedText;
        var keyboard = Keyboard.current;
        if (entry == null || !Application.isFocused || Time.frameCount - _textFrame > 1 ||
            keyboard == null || keyboard.Pointer != _textKeyboard.Pointer) return;
        if (_queuedText.Length < entry.Limit) _queuedText.Append(character);
    }

    private void InsertText(TextEntry entry, char character)
    {
        if (char.IsHighSurrogate(character))
        {
            _pendingHighSurrogate = character;
            return;
        }
        char high = _pendingHighSurrogate;
        _pendingHighSurrogate = '\\0';
        if (char.IsControl(character) || character == '\\u2028' || character == '\\u2029') return;
        string text = char.IsLowSurrogate(character)
            ? (high == '\\0' ? string.Empty : new string(new[] { high, character }))
            : character.ToString();
        InsertText(entry, text);
    }

    private static void InsertText(TextEntry entry, string text)
    {
        int room = entry.Limit - entry.Value.Length + entry.SelectionEnd - entry.SelectionStart;
        if (text.Length != 0 && text.Length <= room) ReplaceSelection(entry, text);
    }

    private static void ReplaceSelection(TextEntry entry, string text)
    {
        int start = entry.SelectionStart;
        int length = entry.SelectionEnd - start;
        if (length != 0 || text.Length != 0) entry.Value = entry.Value.Remove(start, length).Insert(start, text);
        entry.Caret = entry.Anchor = start + text.Length;
        entry.CaretRow = -1;
        entry.PreferredX = -1f;
    }

    private static int PreviousTextIndex(string value, int index) =>
        index > 1 && char.IsLowSurrogate(value[index - 1]) ? index - 2 : Mathf.Max(0, index - 1);

    private static int NextTextIndex(string value, int index) =>
        index < value.Length ? index + (char.IsHighSurrogate(value[index]) ? 2 : 1) : index;

    private static void RefreshTextRows(TextEntry entry)
    {
        if (entry.RowValue == entry.Value && entry.RowWidth == entry.LayoutWidth &&
            entry.RowStyle == entry.LabelStyle) return;
        entry.RowValue = entry.Value;
        entry.RowStyle = entry.LabelStyle;
        entry.RowWidth = entry.LayoutWidth;
        entry.CaretRow = -1;
        entry.PreferredX = -1f;
        entry.Rows.Clear();

        string value = entry.Value;
        int start = 0;
        int newline = value.IndexOf((char)10);
        int hardEnd = newline < 0 ? value.Length : newline;
        while (true)
        {
            int end = entry.Wrap ? WrappedTextEnd(entry, start, hardEnd) : hardEnd;
            entry.Rows.Add(new TextRow(start, end));
            if (end == value.Length) break;
            start = end;
            if (end == hardEnd)
            {
                start++;
                newline = value.IndexOf((char)10, start);
                hardEnd = newline < 0 ? value.Length : newline;
            }
        }
    }

    private static int WrappedTextEnd(TextEntry entry, int start, int end)
    {
        if (start == end) return end;
        string value = entry.Value;
        int low = NextTextIndex(value, start), high = low;
        // Bound each measurement to the vicinity of this row.
        for (int step = 4; high < end; step *= 2)
        {
            high = System.Math.Min(end, start + step);
            if (high < end && char.IsLowSurrogate(value[high])) high--;
            if (TextWidth(entry.LabelStyle, value, start, high, false) > entry.LayoutWidth) break;
            low = high;
        }
        while (low < high)
        {
            int middle = low + (high - low) / 2;
            if (char.IsLowSurrogate(value[middle])) middle--;
            int next = NextTextIndex(value, middle);
            if (TextWidth(entry.LabelStyle, value, start, next, false) > entry.LayoutWidth) high = middle;
            else low = next;
        }
        if (low == end || value[low] == ' ') return low;
        for (int index = low - 1; index > start; index--)
            if (value[index] == ' ') return index + 1;
        return low;
    }

    private static int TextRowAt(TextEntry entry)
    {
        if (entry.CaretRow >= 0 && entry.CaretRow < entry.Rows.Count)
        {
            var row = entry.Rows[entry.CaretRow];
            if (entry.Caret >= row.Start && entry.Caret <= row.End) return entry.CaretRow;
        }
        for (int index = entry.Rows.Count - 1; index > 0; index--)
            if (entry.Caret >= entry.Rows[index].Start) return index;
        return 0;
    }

    private static void MoveTextLine(TextEntry entry, bool up)
    {
        RefreshTextRows(entry);
        int row = TextRowAt(entry);
        int next = row + (up ? -1 : 1);
        if (next < 0 || next >= entry.Rows.Count) return;
        if (entry.PreferredX < 0f)
            entry.PreferredX = TextWidth(entry.LabelStyle, entry.Value, entry.Rows[row].Start, entry.Caret, false);
        entry.Caret = TextIndexAt(entry, entry.LabelStyle, entry.Rows[next], entry.PreferredX);
        entry.CaretRow = next;
    }

    private static string MaskText(string value, int count)
    {
        int glyphs = 0;
        for (int index = 0; index < count; index = NextTextIndex(value, index)) glyphs++;
        return new string('\\u2022', glyphs);
    }

    private static void DrawTextSelection(TextEntry entry, GUIStyle paint, Rect area, float lineHeight, float offsetX, float offsetY)
    {
        string value = entry.Value;
        int first = entry.SelectionStart;
        int last = entry.SelectionEnd;
        bool masked = entry.Mode == TextMode.Password;
        Color previous = GUI.color;
        try
        {
            GUI.color = new Color(0.22f, 0.53f, 0.86f, 0.55f);
            int top = (int)(offsetY / lineHeight);
            for (int index = top; index < entry.Rows.Count; index++)
            {
                var row = entry.Rows[index];
                float y = index * lineHeight - offsetY;
                if (y >= area.height || row.Start >= last) break;
                if (row.End < first) continue;
                int left = System.Math.Max(first, row.Start);
                int right = System.Math.Min(last, row.End);
                float x1 = TextWidth(paint, value, row.Start, left, masked);
                float x2 = TextWidth(paint, value, row.Start, right, masked);
                if (last > row.End && index + 1 < entry.Rows.Count && entry.Rows[index + 1].Start > row.End) x2 += 4f;
                if (x2 > x1)
                    GUI.DrawTexture(new Rect(x1 - offsetX, y + 1f, x2 - x1, Mathf.Max(1f, lineHeight - 2f)), Texture2D.whiteTexture);
            }
        }
        finally { GUI.color = previous; }
    }

    private void CommitTextPointer()
    {
        if (_textPointerTarget != null && _acceptPointer && _down && _pressed == _textPointerId)
            FocusText(_textPointerTarget, _textPointerCaret, _textPointerRow);
        _textPointerTarget = null;
    }

    private static float TextWidth(GUIStyle paint, string value, int start, int end, bool masked) =>
        paint.CalcSize(new GUIContent(masked ? MaskText(value, end) : value.Substring(start, end - start))).x;

    private static int PointerTextRow(TextEntry entry, Rect area, Vector2 pointer, float lineHeight) =>
        Mathf.Clamp((int)((pointer.y - area.y + entry.ScrollY) / lineHeight), 0, entry.Rows.Count - 1);

    private static int TextIndexAt(TextEntry entry, GUIStyle paint, TextRow row, float x)
    {
        string value = entry.Value;
        bool masked = entry.Mode == TextMode.Password;
        int low = row.Start, high = row.End;
        while (low < high)
        {
            int middle = low + (high - low) / 2;
            if (char.IsLowSurrogate(value[middle])) middle--;
            int next = NextTextIndex(value, middle);
            float midpoint = (TextWidth(paint, value, row.Start, middle, masked) + TextWidth(paint, value, row.Start, next, masked)) * 0.5f;
            if (x < midpoint) high = middle;
            else low = next;
        }
        return low;
    }

    private void SelectTextWithPointer(Rect rect, Rect area, int id, TextEntry entry, GUIStyle paint, float lineHeight)
    {
        if (!_acceptPointer) return;
        if (_down)
        {
            AcceptPointer(rect, id);
            if (_pressed != id) return;
            _textPointerTarget = entry;
            _textPointerId = id;
            _textPointerRow = PointerTextRow(entry, area, _pointer, lineHeight);
            _textPointerCaret = TextIndexAt(entry, paint, entry.Rows[_textPointerRow], _pointer.x - area.x + entry.ScrollX);
            _textPointerPosition = _pointer;
        }
        else if (_pressed == id && _focusedText == entry && (_held || _up))
        {
            bool moved = _pointer.x != _textPointerPosition.x || _pointer.y != _textPointerPosition.y;
            if (moved || (_held && !area.Contains(_pointer)))
            {
                int row = PointerTextRow(entry, area, _pointer, lineHeight);
                MoveCaret(entry, TextIndexAt(entry, paint, entry.Rows[row], _pointer.x - area.x + entry.ScrollX), true, row);
            }
            _textPointerPosition = _pointer;
            if (_up) _pressed = -1;
        }
    }

    private void DrawTextField(Rect rect, int id, TextEntry entry, GUIStyle style)
    {
        if (rect.width <= 0f || rect.height <= 0f) return;
        if (Event.current.type != EventType.Repaint) return;
        bool focused = _focusedText == entry;
        bool hovered = GUI.enabled && rect.Contains(Event.current.mousePosition);
        style.Draw(rect, GUIContent.none, hovered, _pressed == id, false, focused);
        var area = new Rect(rect.x + 5f, rect.y, Mathf.Max(0f, rect.width - 10f), rect.height);
        if (area.width <= 0f)
        {
            AcceptPointer(rect, id);
            return;
        }

        if (entry.LabelStyle == null || entry.FieldStyle.Pointer != style.Pointer)
        {
            var label = new GUIStyle { alignment = entry.Mode == TextMode.Multiline ? TextAnchor.UpperLeft : TextAnchor.MiddleLeft,
                font = style.font, fontSize = style.fontSize, fontStyle = style.fontStyle };
            label.normal.textColor = style.normal.textColor;
            entry.LabelStyle = label;
            entry.FieldStyle = style;
        }
        var paint = entry.LabelStyle;
        bool multiline = entry.Mode == TextMode.Multiline;
        bool masked = entry.Mode == TextMode.Password;
        entry.LayoutWidth = entry.Wrap ? area.width : 0f;
        RefreshTextRows(entry);
        float lineHeight = multiline ? Mathf.Max(1f, paint.CalcSize(new GUIContent("Ag")).y) : area.height;
        SelectTextWithPointer(rect, area, id, entry, paint, lineHeight);
        float caretX = 0f, caretY = 0f;
        if (focused)
        {
            int row = TextRowAt(entry);
            caretX = TextWidth(paint, entry.Value, entry.Rows[row].Start, entry.Caret, masked);
            caretY = row * lineHeight;
        }
        bool pendingFocus = _textPointerTarget == entry;
        float offsetX = entry.Wrap ? 0f : pendingFocus ? entry.ScrollX : Mathf.Max(0f, caretX - area.width + 2f);
        float offsetY = pendingFocus ? entry.ScrollY : Mathf.Max(0f, caretY + lineHeight - area.height);
        entry.ScrollX = offsetX;
        entry.ScrollY = offsetY;
        GUI.BeginGroup(area);
        try
        {
            if (focused && entry.HasSelection) DrawTextSelection(entry, paint, area, lineHeight, offsetX, offsetY);
            for (int index = (int)(offsetY / lineHeight); index < entry.Rows.Count; index++)
            {
                float y = index * lineHeight - offsetY;
                if (y >= area.height) break;
                var row = entry.Rows[index];
                var content = new GUIContent(masked ? MaskText(entry.Value, row.End) : entry.Value.Substring(row.Start, row.End - row.Start));
                float width = Mathf.Max(area.width, paint.CalcSize(content).x);
                paint.Draw(new Rect(-offsetX, y, width, lineHeight), content, false, false, false, false);
            }
            if (focused && !entry.HasSelection && Mathf.Repeat(Time.unscaledTime, 1f) < 0.6f)
            {
                Color previous = GUI.color;
                try
                {
                    GUI.color = paint.normal.textColor;
                    float cursorWidth = Mathf.Min(1f, area.width);
                    float cursorLeft = Mathf.Clamp(caretX - offsetX, 0f, area.width - cursorWidth);
                    GUI.DrawTexture(new Rect(cursorLeft, caretY - offsetY + 2f, cursorWidth, Mathf.Max(0f, lineHeight - 4f)), Texture2D.whiteTexture);
                }
                finally { GUI.color = previous; }
            }
        }
        finally { GUI.EndGroup(); }
    }

    private readonly struct TextRow
    {
        public readonly int Start, End;
        public TextRow(int start, int end) { Start = start; End = end; }
    }

    private enum TextMode { SingleLine, Multiline, Password }

    private sealed class TextEntry
    {
        public readonly int Limit;
        public readonly TextMode Mode;
        public readonly bool Wrap;
        public readonly System.Collections.Generic.List<TextRow> Rows = new();
        public string RowValue;
        public GUIStyle RowStyle;
        public float LayoutWidth, RowWidth;
        public string Value = string.Empty;
        public int Caret, Anchor;
        public int SelectionStart => System.Math.Min(Caret, Anchor);
        public int SelectionEnd => System.Math.Max(Caret, Anchor);
        public bool HasSelection => Caret != Anchor;
        public int CaretRow = -1;
        public float PreferredX = -1f;
        public float ScrollX, ScrollY;
        public GUIStyle LabelStyle, FieldStyle;

        public TextEntry(string value, int limit, TextMode mode = TextMode.SingleLine, bool wrap = false)
        {
            Limit = limit;
            Mode = mode;
            Wrap = wrap && mode == TextMode.Multiline;
            SetValue(value);
        }

        public void SetValue(string value)
        {
            Value = NormalizeText(value, Limit, Mode);
            Caret = Anchor = Value.Length;
            CaretRow = -1;
            PreferredX = -1f;
        }
    }

    private static string NormalizeText(string value, int limit, TextMode mode, int maxSource = int.MaxValue)
    {
        int length = System.Math.Min(value?.Length ?? 0, maxSource);
        var normalized = new System.Text.StringBuilder();
        for (int index = 0; index < length && normalized.Length < limit; index++)
        {
            char character = value[index];
            if (char.IsHighSurrogate(character) && index + 1 < length && char.IsLowSurrogate(value[index + 1]))
            {
                if (normalized.Length + 2 > limit) break;
                normalized.Append(character).Append(value[++index]);
            }
            else if (mode == TextMode.Multiline && (character == '\\r' || character == '\\n'))
            {
                if (character == '\\r' && index + 1 < length && value[index + 1] == '\\n') index++;
                normalized.Append('\\n');
            }
            else if (!char.IsSurrogate(character) && !char.IsControl(character) &&
                character != '\\u2028' && character != '\\u2029')
                normalized.Append(character);
        }
        return normalized.ToString();
    }
`;

export function generatePortablePrefab(layout: string): string {
  if (!isPortableLayoutText(layout)) throw new Error("Choose a valid GregUI portable uGUI layout.");
  const source = JSON.parse(layout);
  if (source.system !== "ugui" || source.nodes.length === 0)
    throw new Error("Choose a non-empty GregUI uGUI layout in .gregui.json format.");
  const root = normalizeUiTree({ type: "UXML", children: source.nodes });
  const requiredResources = new Map<string, Set<string>>();
  const collect = (type: string, attributes: Record<string, string>) => {
    const resourceType = type === "Image" ? "Sprite" : type === "RawImage" ? "Texture"
      : type === "Label" || type === "Text" ? "Font"
      : ["TextMeshProUGUI", "TMP_InputField"].includes(type) ? "global::TMPro.TMP_FontAsset" : undefined;
    if (!resourceType) return;
    const value = attributes[type === "Image" ? "spriteResource" : type === "RawImage" ? "textureResource" : "fontResource"];
    if (!value) return;
    const paths = requiredResources.get(resourceType) ?? new Set<string>();
    paths.add(value);
    requiredResources.set(resourceType, paths);
  };
  const walk = (node: UiLayoutNode): void => {
    if (node.type === "Style") return;
    if (["UXML", "VisualTreeAsset", "TemplateContainer"].includes(node.type)) {
      node.children.forEach(walk);
      return;
    }
    const generated = generatedUguiComponents(node);
    let properties = node.attributes;
    for (const component of node.components) {
      const type = canonicalUguiComponent(component);
      if (!type || type === "Selectable")
        throw new Error(`The portable build does not support the ${component.type} component. Use a built-in uGUI component.`);
      if (type === node.type && (type === "Image" || type === "RawImage"))
        properties = Object.assign(Object.create(null), properties, component.attributes);
      else if ((!generated.has(type) && ["Image", "RawImage", "TextMeshProUGUI"].includes(type)) ||
        (type === "Image" && ["Dropdown", "Scrollbar"].includes(node.type)))
        collect(type, component.attributes);
    }
    collect(node.type, properties);
    node.children.forEach(walk);
  };
  walk(root);
  return generateUgui(root, "GregGenerated_Portable_Ugui_Screen", requiredResources);
}

function generateUgui(root: UiLayoutNode, className: string, batchResources?: ReadonlyMap<string, ReadonlySet<string>>): string {
  const lines = csharpHeader(className, ["using UnityEngine.UI;"]);
  let id = 0;
  const customComponents = new Set<string>();
  const handlers: string[] = [];
  const objectVariables = new Map<string, { key: string; node: UiLayoutNode; components: Set<string> }>();
  const parents = new WeakMap<UiLayoutNode, UiLayoutNode>();
  const indexParents = (node: UiLayoutNode) => {
    for (const child of node.children) { parents.set(child, node); indexParents(child); }
  };
  indexParents(root);
  const links: Array<{ owner: string; ownerNode: UiLayoutNode; property: string; target: string; type: "Graphic" | "Scrollbar" | "child" }> = [];
  const isDescendant = (node: UiLayoutNode, parent: UiLayoutNode) => {
    for (let ancestor = parents.get(node); ancestor; ancestor = parents.get(ancestor))
      if (ancestor === parent) return true;
    return false;
  };
  const emitLinks = () => {
    for (const link of links) {
      const target = objectVariables.get(link.target);
      if (!target) {
        lines.push(`        // GregUI link ${link.property} has no target in this layout.`);
        continue;
      }
      const compatible = link.type === "Scrollbar" ? target.components.has("Scrollbar")
        : link.type === "Graphic" ? ["Image", "RawImage", "Text", "TextMeshProUGUI"].some(type => target.components.has(type))
        : isDescendant(target.node, link.ownerNode);
      if (!compatible) {
        lines.push(`        // GregUI link ${link.property} has an incompatible target in this layout.`);
        continue;
      }
      const component = link.type === "child" ? "" : `.GetComponent<global::UnityEngine.UI.${link.type}>()`;
      lines.push(`        ${link.owner}.${link.property} = ${target.key}${component};`);
    }
  };
  const emit = (node: UiLayoutNode, parent: string, depth: number, isCanvasRoot = false, scrollContent = false): void => {
    const pad = "    ".repeat(depth);
    const index = ++id;
    if (node.type === "Style") {
      const metadata = sourceMetadataComment(node, pad);
      if (metadata) lines.push(metadata);
      return;
    }
    if (["UXML", "VisualTreeAsset", "TemplateContainer"].includes(node.type)) {
      const metadata = sourceMetadataComment(node, pad);
      if (metadata) lines.push(metadata);
      for (const child of node.children) emit(child, parent, depth, false, scrollContent);
      return;
    }
    const metadata = sourceMetadataComment(node, pad);
    if (metadata) lines.push(metadata);
    for (const component of node.components)
      if (!canonicalUguiComponent(component)) customComponents.add(component.type);
    const key = `element${index}`;
    const objectId = node.attributes["data-gregui-object-id"];
    if (objectId !== undefined) {
      if (!/^[A-Za-z0-9_-]{1,64}$/.test(objectId) || objectVariables.has(objectId))
        throw new Error("Unity object IDs must be unique and contain only letters, digits, hyphens or underscores.");
    }
    const caption = node.text || node.name || node.type;
    const paint = inlinePaint(node.style);
    const textColor = solidColor(paint.get("color") ?? node.attributes.color) ?? "new Color(0.90f, 0.93f, 0.97f, 1f)";
    const backgroundColor = solidColor(paint.get("background-color"));
    const fontSize = paintFontSize(paint.get("font-size") ?? node.attributes.fontSize);
    const applyFontSize = (variable: string) => {
      if (fontSize !== undefined) lines.push(`${pad}${variable}.fontSize = ${fontSize};`);
    };
    const objectName = csString(node.name || `${node.type}_${index}`);
    if (node.type === "Dropdown" || node.type === "Scrollbar") {
      lines.push(
        `${pad}var ${key}Control = DefaultControls.Create${node.type}(new DefaultControls.Resources());`,
        `${pad}${key}Control.name = ${objectName};`,
        `${pad}var ${key} = ${key}Control.GetComponent<RectTransform>();`,
        `${pad}${key}.SetParent(${parent}, false);`
      );
    } else {
      lines.push(`${pad}var ${key} = CreateRect(${parent}, ${objectName});`);
      if (isCanvasRoot) lines.push(`${pad}if (bindActions) _generatedRoot = ${key};`);
    }
    if (node.attributes["data-gregui-active"] === "false") lines.push(`${pad}${key}.gameObject.SetActive(false);`);
    const manualRectTransform = emitUguiRectTransform(lines, node, key, pad);
    if (node.type === "Canvas" && !manualRectTransform && node.attributes.renderMode !== "WorldSpace") {
      lines.push(`${pad}${key}.anchorMin = Vector2.zero;`, `${pad}${key}.anchorMax = Vector2.one;`, `${pad}${key}.offsetMin = Vector2.zero;`, `${pad}${key}.offsetMax = Vector2.zero;`);
    }
    const builtInComponents = generatedUguiComponents(node);
    const stackedLayoutGroup = node.components.map(canonicalUguiComponent).find(type => type === "HorizontalLayoutGroup" || type === "VerticalLayoutGroup" || type === "GridLayoutGroup");
    if (stackedLayoutGroup && generatedLayoutGroupType(node)) {
      builtInComponents.delete("HorizontalLayoutGroup"); builtInComponents.delete("VerticalLayoutGroup"); builtInComponents.delete("GridLayoutGroup");
      builtInComponents.add(stackedLayoutGroup);
    }
    validateUguiComponentStack(node);
    if (objectId !== undefined) objectVariables.set(objectId, {
      key, node, components: new Set([...builtInComponents, ...node.components.map(canonicalUguiComponent)
        .filter((type): type is string => type !== undefined)]),
    });
    node.components.forEach((component, componentIndex) => {
      const type = componentTypeName(component);
      const canonical = canonicalUguiComponent(component);
      if (canonical && builtInComponents.has(canonical)) {
        lines.push(`${pad}// ${type} is already created by the ${node.type} block; its block Inspector fields control that component.`);
      } else {
        emitUguiComponent(lines, component, key, pad, componentIndex + 1);
        for (const [attribute, property, targetType] of (canonical && uguiLinkTargets[canonical]) || []) {
          const target = component.attributes[attribute];
          if (target) links.push({ owner: `${key}Component${componentIndex + 1}`, ownerNode: node, property, target, type: targetType });
        }
      }
    });
    const stackedLayoutIndex = node.components.findIndex(component => canonicalUguiComponent(component) === "LayoutElement");
    let layoutElementVariable = node.type === "LayoutElement" ? undefined : stackedLayoutIndex >= 0 ? `${key}Component${stackedLayoutIndex + 1}` : undefined;
    if (manualRectTransform && node.type !== "LayoutElement" && node.attributes["data-gregui-use-parent-layout"] !== "true") {
      if (!layoutElementVariable) {
        layoutElementVariable = `${key}RectLayout`;
        lines.push(`${pad}var ${layoutElementVariable} = ${key}.gameObject.AddComponent<LayoutElement>();`);
      }
      lines.push(`${pad}${layoutElementVariable}.ignoreLayout = true;`);
    }
    const scrollbarDirection = node.type === "Scrollbar"
      ? enumSetting(node.attributes.direction, ["LeftToRight", "RightToLeft", "BottomToTop", "TopToBottom"], "LeftToRight") : undefined;
    const verticalScrollbar = scrollbarDirection === "BottomToTop" || scrollbarDirection === "TopToBottom";
    const factorySize = node.type === "Dropdown" ? [160, 30]
      : node.type === "Scrollbar" ? (verticalScrollbar ? [20, 160] : [160, 20]) : undefined;
    const defaultSize = factorySize ?? (node.type === "TMP_InputField" ? [160, 30]
      : node.type === "ScrollView" ? [240, 200]
      : scrollContent && ["Button", "Toggle", "TextField", "InputField", "Slider"].includes(node.type) ? [160, 30] : undefined);
    const styleWidth = styleNumber(node.style, "width");
    const styleHeight = styleNumber(node.style, "height");
    if (defaultSize && !manualRectTransform) {
      const rectWidth = numberSetting(styleWidth, defaultSize[0], 0);
      const rectHeight = numberSetting(styleHeight, defaultSize[1], 0);
      lines.push(`${pad}${key}.sizeDelta = new Vector2(${rectWidth}, ${rectHeight});`);
    }
    const preferredSize = !manualRectTransform && !layoutElementVariable ? defaultSize : undefined;
    const width = styleWidth ?? preferredSize?.[0].toString();
    const height = styleHeight ?? preferredSize?.[1].toString();
    if ((width !== undefined || height !== undefined) && node.type !== "LayoutElement") {
      if (!layoutElementVariable && node.type !== "LayoutElement") {
        layoutElementVariable = `${key}Layout`;
        lines.push(`${pad}var ${layoutElementVariable} = ${key}.gameObject.AddComponent<LayoutElement>();`);
      }
      if (layoutElementVariable) {
        if (width !== undefined && Number(width) >= 0) lines.push(`${pad}${layoutElementVariable}.preferredWidth = ${width}f;`);
        if (height !== undefined && Number(height) >= 0) lines.push(`${pad}${layoutElementVariable}.preferredHeight = ${height}f;`);
      }
    }
    if (node.type === "ScrollView") {
      const stack = node.components.find(component => canonicalUguiComponent(component) === "ScrollRect");
      const settings = Object.assign(Object.create(null), stack?.attributes ?? {}, node.attributes) as Record<string, string>;
      const modes = ["Vertical", "Horizontal", "VerticalAndHorizontal", "None"];
      const mode = enumSetting(node.attributes.mode, modes, "");
      const horizontal = mode ? mode === "Horizontal" || mode === "VerticalAndHorizontal" : settings.horizontal === "true";
      const vertical = mode ? mode === "Vertical" || mode === "VerticalAndHorizontal" : settings.vertical !== "false";
      const visibility = enumSetting(settings.scrollbarVisibility, ["None", "Permanent", "AutoHide", "AutoHideAndExpandViewport"], "None");
      const horizontalBar = horizontal && visibility !== "None";
      const verticalBar = vertical && visibility !== "None";
      const reserveGutter = visibility !== "AutoHideAndExpandViewport";
      lines.push(
        `${pad}var ${key}Viewport = CreateRect(${key}, "Viewport");`,
        `${pad}${key}Viewport.anchorMin = Vector2.zero;`,
        `${pad}${key}Viewport.anchorMax = Vector2.one;`,
        `${pad}${key}Viewport.offsetMin = new Vector2(0f, ${horizontalBar && reserveGutter ? 16 : 0}f);`,
        `${pad}${key}Viewport.offsetMax = new Vector2(${verticalBar && reserveGutter ? -16 : 0}f, 0f);`,
        `${pad}${key}Viewport.gameObject.AddComponent<Image>();`,
        `${pad}var ${key}Mask = ${key}Viewport.gameObject.AddComponent<Mask>();`,
        `${pad}${key}Mask.showMaskGraphic = false;`,
        `${pad}var ${key}Content = CreateRect(${key}Viewport, "Content");`,
        `${pad}${key}Content.anchorMin = new Vector2(0f, ${vertical ? 1 : 0}f);`,
        `${pad}${key}Content.anchorMax = new Vector2(${horizontal ? 0 : 1}f, 1f);`,
        `${pad}${key}Content.pivot = Vector2.up;`,
        `${pad}${key}Content.sizeDelta = Vector2.zero;`,
        `${pad}${key}Content.anchoredPosition = Vector2.zero;`,
        `${pad}var ${key}ContentLayout = ${key}Content.gameObject.AddComponent<${horizontal && !vertical ? "HorizontalLayoutGroup" : "VerticalLayoutGroup"}>();`,
        `${pad}${key}ContentLayout.childControlWidth = true;`,
        `${pad}${key}ContentLayout.childControlHeight = true;`,
        `${pad}${key}ContentLayout.childForceExpandWidth = ${!horizontal};`,
        `${pad}${key}ContentLayout.childForceExpandHeight = false;`,
        `${pad}var ${key}ContentSize = ${key}Content.gameObject.AddComponent<ContentSizeFitter>();`,
        `${pad}var ${key}Scroll = ${key}.gameObject.AddComponent<ScrollRect>();`,
        `${pad}${key}Scroll.horizontal = ${horizontal};`,
        `${pad}${key}Scroll.vertical = ${vertical};`,
        `${pad}${key}Scroll.movementType = ScrollRect.MovementType.${enumSetting(settings.movementType, ["Unrestricted", "Elastic", "Clamped"], "Elastic")};`,
        `${pad}${key}Scroll.inertia = ${boolSetting(settings.inertia, true)};`,
        `${pad}${key}Scroll.scrollSensitivity = ${numberSetting(settings.scrollSensitivity, 1, 0, 100_000)};`,
        `${pad}${key}Scroll.viewport = ${key}Viewport;`,
        `${pad}${key}Scroll.content = ${key}Content;`
      );
      if (horizontal) lines.push(`${pad}${key}ContentSize.horizontalFit = ContentSizeFitter.FitMode.PreferredSize;`);
      if (vertical) lines.push(`${pad}${key}ContentSize.verticalFit = ContentSizeFitter.FitMode.PreferredSize;`);
      for (const axis of ["horizontal", "vertical"] as const) {
        const across = axis === "horizontal";
        if (across ? !horizontalBar : !verticalBar) continue;
        const scrollbar = `${key}${across ? "Horizontal" : "Vertical"}Bar`;
        lines.push(
          `${pad}var ${scrollbar} = DefaultControls.CreateScrollbar(new DefaultControls.Resources()).GetComponent<Scrollbar>();`,
          `${pad}${scrollbar}.name = "${across ? "Horizontal" : "Vertical"} Scrollbar";`,
          `${pad}${scrollbar}.SetDirection(Scrollbar.Direction.${across ? "LeftToRight" : "BottomToTop"}, true);`,
          `${pad}var ${scrollbar}Rect = ${scrollbar}.GetComponent<RectTransform>();`,
          `${pad}${scrollbar}Rect.SetParent(${key}, false);`,
          `${pad}${scrollbar}Rect.anchorMin = Vector2.${across ? "zero" : "right"};`,
          `${pad}${scrollbar}Rect.anchorMax = Vector2.${across ? "right" : "one"};`,
          `${pad}${scrollbar}Rect.pivot = Vector2.${across ? "zero" : "one"};`,
          `${pad}${scrollbar}Rect.offsetMin = new Vector2(${across ? 0 : -16}f, ${!across && horizontalBar ? 16 : 0}f);`,
          `${pad}${scrollbar}Rect.offsetMax = new Vector2(${across && verticalBar ? -16 : 0}f, ${across ? 16 : 0}f);`,
          `${pad}${key}Scroll.${axis}Scrollbar = ${scrollbar};`,
          `${pad}${key}Scroll.${axis}ScrollbarVisibility = ScrollRect.ScrollbarVisibility.${visibility};`
        );
      }
      for (const child of node.children) emit(child, `${key}Content`, depth, false, true);
      return;
    }
    const layoutTypes: Record<string, string> = Object.assign(Object.create(null), { VisualElement: "VerticalLayoutGroup", Panel: "VerticalLayoutGroup", VerticalGroup: "VerticalLayoutGroup", VerticalLayout: "VerticalLayoutGroup", HorizontalGroup: "HorizontalLayoutGroup", HorizontalLayout: "HorizontalLayoutGroup", GridLayout: "GridLayoutGroup" });
    if (Object.hasOwn(layoutTypes, node.type) || ["Foldout", "GroupBox"].includes(node.type)) {
      const defaultComponentType = ["VisualElement", "Foldout", "GroupBox"].includes(node.type)
        ? (isHorizontal(node) ? "HorizontalLayoutGroup" : "VerticalLayoutGroup")
        : Object.hasOwn(layoutTypes, node.type) ? layoutTypes[node.type] : (isHorizontal(node) ? "HorizontalLayoutGroup" : "VerticalLayoutGroup");
      const stackedGroup = node.components.find(component => ["HorizontalLayoutGroup", "VerticalLayoutGroup", "GridLayoutGroup"].includes(canonicalUguiComponent(component) || ""));
      const componentType = stackedGroup ? canonicalUguiComponent(stackedGroup) || defaultComponentType : defaultComponentType;
      lines.push(`${pad}var ${key}LayoutGroup = ${key}.gameObject.AddComponent<${componentType}>();`);
      const layoutAttributes = Object.assign(Object.create(null), stackedGroup?.attributes || {}, node.attributes);
      if (componentType !== "GridLayoutGroup") lines.push(`${pad}${key}LayoutGroup.childControlWidth = true;`, `${pad}${key}LayoutGroup.childControlHeight = true;`, `${pad}${key}LayoutGroup.childForceExpandWidth = true;`, `${pad}${key}LayoutGroup.childForceExpandHeight = false;`);
      const spacingValue = layoutAttributes.spacing || styleNumber(node.style, "spacing");
      const spacing = numberSetting(spacingValue, 8, 0, 100_000);
      if (componentType !== "GridLayoutGroup" && spacingValue) lines.push(`${pad}${key}LayoutGroup.spacing = ${spacing};`);
      if (componentType === "HorizontalLayoutGroup" || componentType === "VerticalLayoutGroup") {
        for (const property of ["childControlWidth", "childControlHeight", "childForceExpandWidth", "childForceExpandHeight", "childScaleWidth", "childScaleHeight", "reverseArrangement"]) {
          if (layoutAttributes[property] === "true" || layoutAttributes[property] === "false") lines.push(`${pad}${key}LayoutGroup.${property} = ${layoutAttributes[property]};`);
        }
        const paddingKeys = ["paddingLeft", "paddingRight", "paddingTop", "paddingBottom"];
        if (paddingKeys.some(property => layoutAttributes[property] !== undefined)) {
          const values = paddingKeys.map(property => `Mathf.RoundToInt(${numberSetting(layoutAttributes[property], 0, 0, 100_000)})`);
          lines.push(`${pad}${key}LayoutGroup.padding = new RectOffset(${values.join(", ")});`);
        }
        const alignments = ["UpperLeft", "UpperCenter", "UpperRight", "MiddleLeft", "MiddleCenter", "MiddleRight", "LowerLeft", "LowerCenter", "LowerRight"];
        if (alignments.includes(layoutAttributes.childAlignment)) lines.push(`${pad}${key}LayoutGroup.childAlignment = TextAnchor.${layoutAttributes.childAlignment};`);
      }
      if (componentType === "GridLayoutGroup") {
        const cellWidth = numberSetting(layoutAttributes.cellWidth, 100, 0, 100_000);
        const cellHeight = numberSetting(layoutAttributes.cellHeight, 100, 0, 100_000);
        const spacingX = numberSetting(layoutAttributes.spacingX, 8, 0, 100_000);
        const spacingY = numberSetting(layoutAttributes.spacingY, 8, 0, 100_000);
        const count = numberSetting(layoutAttributes.constraintCount, 2, 1, 1000);
        const constraint = ["Flexible", "FixedColumnCount", "FixedRowCount"].includes(layoutAttributes.constraint) ? layoutAttributes.constraint : "FixedColumnCount";
        lines.push(`${pad}${key}LayoutGroup.cellSize = new Vector2(${cellWidth}, ${cellHeight});`, `${pad}${key}LayoutGroup.spacing = new Vector2(${spacingX}, ${spacingY});`, `${pad}${key}LayoutGroup.constraint = GridLayoutGroup.Constraint.${constraint};`, `${pad}${key}LayoutGroup.constraintCount = Mathf.RoundToInt(${count});`);
      }
      for (const child of node.children) emit(child, key, depth);
      return;
    }
    if (["Canvas", "ContentSizeFitter", "LayoutElement", "CanvasGroup", "Mask", "RectMask2D"].includes(node.type)) {
      lines.push(`${pad}var ${key}Component = ${key}.gameObject.AddComponent<${node.type}>();`);
      if (node.type === "Canvas") {
        const canvasRenderMode = ["ScreenSpaceOverlay", "ScreenSpaceCamera", "WorldSpace"].includes(node.attributes.renderMode) ? node.attributes.renderMode : "ScreenSpaceOverlay";
        lines.push(`${pad}${key}Component.renderMode = RenderMode.${canvasRenderMode};`);
        if (canvasRenderMode === "ScreenSpaceOverlay" && isCanvasRoot) lines.push(`${pad}if (bindActions) ${key}.SetParent(null, false); // Overlay Canvas must be at the top level of the runtime hierarchy.`);
        else if (canvasRenderMode === "ScreenSpaceOverlay") lines.push(`${pad}// Move this Overlay Canvas to the scene hierarchy root in Unity.`);
        if (canvasRenderMode === "ScreenSpaceCamera") lines.push(`${pad}// Assign ${key}Component.worldCamera in Unity for ScreenSpaceCamera rendering.`);
        if (node.attributes.pixelPerfect === "true" || node.attributes.pixelPerfect === "false") lines.push(`${pad}${key}Component.pixelPerfect = ${node.attributes.pixelPerfect};`);
        if (node.attributes.planeDistance !== undefined) lines.push(`${pad}${key}Component.planeDistance = ${numberSetting(node.attributes.planeDistance, 100, 0, 100_000)};`);
        if (node.attributes.sortingOrder !== undefined) lines.push(`${pad}${key}Component.sortingOrder = Mathf.RoundToInt(${numberSetting(node.attributes.sortingOrder, 0, -32_768, 32_767)});`);
        if (node.attributes.overrideSorting === "true" || node.attributes.overrideSorting === "false") lines.push(`${pad}${key}Component.overrideSorting = ${node.attributes.overrideSorting};`);
        if (node.attributes.targetDisplay !== undefined) lines.push(`${pad}${key}Component.targetDisplay = Mathf.RoundToInt(${numberSetting(node.attributes.targetDisplay, 0, 0, 7)});`);
        const scaler = node.components.find(component => canonicalUguiComponent(component) === "CanvasScaler");
        const scalerAttrs = scaler?.attributes || Object.create(null);
        lines.push(`${pad}var ${key}Scaler = ${key}.gameObject.AddComponent<CanvasScaler>();`);
        const scaleModes = ["ConstantPixelSize", "ScaleWithScreenSize", "ConstantPhysicalSize"];
        const screenMatchModes = ["MatchWidthOrHeight", "Expand", "Shrink"];
        const units = ["Centimeters", "Millimeters", "Inches", "Points", "Picas"];
        const scaleMode = scaleModes.includes(scalerAttrs.uiScaleMode) ? scalerAttrs.uiScaleMode : "ScaleWithScreenSize";
        lines.push(`${pad}${key}Scaler.uiScaleMode = CanvasScaler.ScaleMode.${scaleMode};`);
        lines.push(`${pad}${key}Scaler.scaleFactor = ${numberSetting(scalerAttrs.scaleFactor, 1, 0.01, 100)};`);
        lines.push(`${pad}${key}Scaler.referenceResolution = new Vector2(${numberSetting(scalerAttrs.referenceResolutionX, 1920, 1, 100_000)}, ${numberSetting(scalerAttrs.referenceResolutionY, 1080, 1, 100_000)});`);
        const matchMode = screenMatchModes.includes(scalerAttrs.screenMatchMode) ? scalerAttrs.screenMatchMode : "MatchWidthOrHeight";
        lines.push(`${pad}${key}Scaler.screenMatchMode = CanvasScaler.ScreenMatchMode.${matchMode};`);
        lines.push(`${pad}${key}Scaler.matchWidthOrHeight = ${numberSetting(scalerAttrs.matchWidthOrHeight, 0.5, 0, 1)};`);
        lines.push(`${pad}${key}Scaler.referencePixelsPerUnit = ${numberSetting(scalerAttrs.referencePixelsPerUnit, 100, 0.01, 100_000)};`);
        const unit = units.includes(scalerAttrs.physicalUnit) ? scalerAttrs.physicalUnit : "Points";
        lines.push(`${pad}${key}Scaler.physicalUnit = CanvasScaler.Unit.${unit};`);
        lines.push(`${pad}${key}Scaler.fallbackScreenDPI = ${numberSetting(scalerAttrs.fallbackScreenDPI, 96, 1, 10_000)};`);
        lines.push(`${pad}${key}Scaler.defaultSpriteDPI = ${numberSetting(scalerAttrs.defaultSpriteDPI, 96, 1, 10_000)};`);
        lines.push(`${pad}${key}Scaler.dynamicPixelsPerUnit = ${numberSetting(scalerAttrs.dynamicPixelsPerUnit, 1, 0.01, 100_000)};`);
        const raycaster = node.components.find(component => canonicalUguiComponent(component) === "GraphicRaycaster");
        const raycasterVariable = `${key}Raycaster`;
        lines.push(`${pad}var ${raycasterVariable} = ${key}.gameObject.AddComponent<GraphicRaycaster>();`);
        emitGraphicRaycasterSettings(lines, raycasterVariable, raycaster?.attributes || Object.create(null), pad);
      } else if (node.type === "LayoutElement") {
        if (manualRectTransform) lines.push(`${pad}${key}Component.ignoreLayout = true;`);
        const width = styleNumber(node.style, "width");
        const height = styleNumber(node.style, "height");
        if (width !== undefined && Number(width) >= 0) lines.push(`${pad}${key}Component.preferredWidth = ${width}f;`);
        if (height !== undefined && Number(height) >= 0) lines.push(`${pad}${key}Component.preferredHeight = ${height}f;`);
        for (const property of ["minWidth", "minHeight", "preferredWidth", "preferredHeight", "flexibleWidth", "flexibleHeight"]) {
          if (node.attributes[property]) lines.push(`${pad}${key}Component.${property} = ${numberSetting(node.attributes[property], 0, 0, 100_000)};`);
        }
      } else if (node.type === "ContentSizeFitter") {
        for (const axis of ["horizontalFit", "verticalFit"]) {
          const fit = node.attributes[axis];
          if (fit === "MinSize" || fit === "PreferredSize") lines.push(`${pad}${key}Component.${axis} = ContentSizeFitter.FitMode.${fit};`);
        }
      } else if (node.type === "CanvasGroup") {
        lines.push(`${pad}${key}Component.alpha = ${numberSetting(node.attributes.alpha, 1, 0, 1)};`);
        if (node.attributes.interactable === "false") lines.push(`${pad}${key}Component.interactable = false;`);
        if (node.attributes.blocksRaycasts === "false") lines.push(`${pad}${key}Component.blocksRaycasts = false;`);
      } else if (node.type === "Mask") {
        const mask = node.components.find(component => canonicalUguiComponent(component) === "Mask");
        emitMaskSettings(lines, `${key}Component`, Object.assign(Object.create(null), node.attributes, mask?.attributes || {}), pad);
      } else if (node.type === "RectMask2D") {
        const mask = node.components.find(component => canonicalUguiComponent(component) === "RectMask2D");
        emitRectMask2DSettings(lines, `${key}Component`, Object.assign(Object.create(null), node.attributes, mask?.attributes || {}), pad);
      }
      for (const child of node.children) emit(child, key, depth);
      return;
    }
    if (node.type === "Label" || node.type === "Text") {
      const text = `${key}Text`;
      lines.push(`${pad}var ${text} = ${key}.gameObject.AddComponent<Text>();`, `${pad}${text}.font = GregGeneratedDefaultFont();`,
        `${pad}${text}.text = ${csString(node.type === "Text" ? node.text : caption)};`, `${pad}${text}.color = ${textColor};`);
      if (node.attributes.fontResource)
        lines.push(`${pad}${text}.font = Resources.Load<Font>(${csString(node.attributes.fontResource)}) ?? ${text}.font;`);
      if (node.attributes.alignment) {
        const alignment = enumSetting(node.attributes.alignment, ["UpperLeft", "UpperCenter", "UpperRight", "MiddleLeft", "MiddleCenter", "MiddleRight", "LowerLeft", "LowerCenter", "LowerRight"], "UpperLeft");
        lines.push(`${pad}${text}.alignment = TextAnchor.${alignment};`);
      }
      if (node.attributes.raycastTarget !== undefined) lines.push(`${pad}${text}.raycastTarget = ${boolSetting(node.attributes.raycastTarget, true)};`);
      if (node.attributes.supportRichText !== undefined) lines.push(`${pad}${text}.supportRichText = ${boolSetting(node.attributes.supportRichText, true)};`);
      applyFontSize(text);
    } else if (node.type === "TextMeshProUGUI") {
      const text = `${key}Text`;
      lines.push(
        `${pad}var ${text} = ${key}.gameObject.AddComponent<global::TMPro.TextMeshProUGUI>();`,
        `${pad}${text}.text = ${csString(node.text)};`,
        `${pad}${text}.color = ${textColor};`,
        `${pad}${text}.raycastTarget = ${boolSetting(node.attributes.raycastTarget, false)};`
      );
      emitTmpTextOptions(lines, text, node.attributes, pad);
      const authoredSize = numericValue(node.attributes.fontSize, 0.01, 512);
      if (!paint.has("font-size") && authoredSize !== undefined)
        lines.push(`${pad}${text}.fontSize = ${authoredSize}f;`);
      else applyFontSize(text);
    } else if (node.type === "Image") {
      lines.push(`${pad}var ${key}Image = ${key}.gameObject.AddComponent<Image>();`);
      const image = node.components.find(component => canonicalUguiComponent(component) === "Image");
      emitImageSettings(lines, `${key}Image`, Object.assign(Object.create(null), node.attributes, image?.attributes || {}), pad);
    } else if (node.type === "RawImage") {
      const rawImage = node.components.find(component => canonicalUguiComponent(component) === "RawImage");
      lines.push(`${pad}var ${key}RawImage = ${key}.gameObject.AddComponent<RawImage>();`);
      emitRawImageSettings(lines, `${key}RawImage`, Object.assign(Object.create(null), node.attributes, rawImage?.attributes || {}), pad);
    } else if (node.type === "Scrollbar") {
      lines.push(
        `${pad}var ${key}Scrollbar = ${key}Control.GetComponent<Scrollbar>();`,
        `${pad}${key}Scrollbar.SetDirection(Scrollbar.Direction.${scrollbarDirection}, false);`,
        `${pad}${key}Scrollbar.size = ${numberSetting(node.attributes.size, 0.2, 0, 1)};`,
        `${pad}${key}Scrollbar.numberOfSteps = Mathf.RoundToInt(${numberSetting(node.attributes.numberOfSteps, 0, 0, 1000)});`,
        `${pad}${key}Scrollbar.SetValueWithoutNotify(${numberSetting(node.value, 0.5, 0, 1)});`,
        `${pad}${key}Scrollbar.interactable = ${boolSetting(node.attributes.interactable, true)};`,
        `${pad}${key}Scrollbar.targetGraphic.color = new Color(0.35f, 0.70f, 0.95f, 1f);`,
        `${pad}${key}Control.GetComponent<Image>().color = ${backgroundColor ?? "new Color(0.12f, 0.16f, 0.22f, 1f)"};`
      );
    } else if (node.type === "Dropdown") {
      const options = (node.attributes.choices ?? "").split(",").map(option => option.trim()).filter(Boolean).slice(0, 64);
      const selectedIndex = options.indexOf(node.value);
      lines.push(
        `${pad}var ${key}Dropdown = ${key}Control.GetComponent<Dropdown>();`,
        `${pad}${key}Dropdown.ClearOptions();`,
        `${pad}${key}Dropdown.AddOptions(new System.Collections.Generic.List<string> { ${options.map(csString).join(", ")} });`,
        `${pad}${key}Dropdown.SetValueWithoutNotify(${Math.max(0, selectedIndex)});`,
        `${pad}${key}Dropdown.RefreshShownValue();`,
        `${pad}${key}Dropdown.interactable = ${boolSetting(node.attributes.interactable, true)};`,
        `${pad}${key}Dropdown.targetGraphic.color = ${backgroundColor ?? "new Color(0.16f, 0.23f, 0.32f, 1f)"};`,
        `${pad}${key}Dropdown.captionText.color = ${textColor};`
      );
      applyFontSize(`${key}Dropdown.captionText`);
      applyFontSize(`${key}Dropdown.itemText`);
    } else if (node.type === "Button") {
      const handler = `OnButton${index}Clicked`;
      handlers.push(`    private void ${handler}()\n    {\n        // TODO: Add the screen action.\n    }`);
      lines.push(`${pad}var ${key}Image = ${key}.gameObject.AddComponent<Image>();`, `${pad}${key}Image.color = ${backgroundColor ?? "new Color(0.16f, 0.23f, 0.32f, 1f)"};`, `${pad}var ${key}Button = ${key}.gameObject.AddComponent<Button>();`, `${pad}${key}Button.targetGraphic = ${key}Image;`, `${pad}if (bindActions) ${key}Button.onClick.AddListener(${handler});`, `${pad}var ${key}LabelRect = CreateRect(${key}, "Label");`, `${pad}${key}LabelRect.anchorMin = Vector2.zero;`, `${pad}${key}LabelRect.anchorMax = Vector2.one;`, `${pad}${key}LabelRect.offsetMin = Vector2.zero;`, `${pad}${key}LabelRect.offsetMax = Vector2.zero;`, `${pad}var ${key}Label = ${key}LabelRect.gameObject.AddComponent<Text>();`, `${pad}${key}Label.font = GregGeneratedDefaultFont();`, `${pad}${key}Label.text = ${csString(caption)};`, `${pad}${key}Label.alignment = TextAnchor.MiddleCenter;`, `${pad}${key}Label.color = ${textColor};`, `${pad}${key}Label.raycastTarget = false;`);
      applyFontSize(`${key}Label`);
    } else if (node.type === "Toggle") {
      lines.push(`${pad}var ${key}Image = ${key}.gameObject.AddComponent<Image>();`, `${pad}${key}Image.color = ${backgroundColor ?? "new Color(0.12f, 0.16f, 0.22f, 1f)"};`, `${pad}var ${key}Toggle = ${key}.gameObject.AddComponent<Toggle>();`, `${pad}${key}Toggle.targetGraphic = ${key}Image;`, `${pad}${key}Toggle.isOn = ${node.value.toLowerCase() === "true" ? "true" : "false"};`, `${pad}var ${key}Check = CreateRect(${key}, "Checkmark");`, `${pad}${key}Check.anchorMin = new Vector2(0f, 0.5f);`, `${pad}${key}Check.anchorMax = new Vector2(0f, 0.5f);`, `${pad}${key}Check.sizeDelta = new Vector2(16f, 16f);`, `${pad}${key}Check.anchoredPosition = new Vector2(10f, 0f);`, `${pad}var ${key}Graphic = ${key}Check.gameObject.AddComponent<Image>();`, `${pad}${key}Graphic.color = new Color(0.35f, 0.70f, 0.95f, 1f);`, `${pad}${key}Toggle.graphic = ${key}Graphic;`, `${pad}var ${key}LabelRect = CreateRect(${key}, "Label");`, `${pad}${key}LabelRect.anchorMin = Vector2.zero;`, `${pad}${key}LabelRect.anchorMax = Vector2.one;`, `${pad}${key}LabelRect.offsetMin = new Vector2(32f, 0f);`, `${pad}${key}LabelRect.offsetMax = Vector2.zero;`, `${pad}var ${key}Label = ${key}LabelRect.gameObject.AddComponent<Text>();`, `${pad}${key}Label.font = GregGeneratedDefaultFont();`, `${pad}${key}Label.text = ${csString(caption)};`, `${pad}${key}Label.color = ${textColor};`, `${pad}${key}Label.raycastTarget = false;`);
      applyFontSize(`${key}Label`);
    } else if (node.type === "Slider") {
      const minimum = numberSetting(node.attributes.minValue, 0, -1_000_000, 1_000_000);
      const maximum = numberSetting(node.attributes.maxValue, 1, -1_000_000, 1_000_000);
      lines.push(`${pad}var ${key}Track = ${key}.gameObject.AddComponent<Image>();`, `${pad}${key}Track.color = ${backgroundColor ?? "new Color(0.12f, 0.16f, 0.22f, 1f)"};`, `${pad}var ${key}Fill = CreateRect(${key}, "Fill");`, `${pad}${key}Fill.anchorMin = Vector2.zero;`, `${pad}${key}Fill.anchorMax = new Vector2(0.5f, 1f);`, `${pad}${key}Fill.offsetMin = Vector2.zero;`, `${pad}${key}Fill.offsetMax = Vector2.zero;`, `${pad}var ${key}FillGraphic = ${key}Fill.gameObject.AddComponent<Image>();`, `${pad}${key}FillGraphic.color = new Color(0.35f, 0.70f, 0.95f, 1f);`, `${pad}var ${key}Handle = CreateRect(${key}, "Handle");`, `${pad}${key}Handle.anchorMin = new Vector2(0.5f, 0f);`, `${pad}${key}Handle.anchorMax = new Vector2(0.5f, 1f);`, `${pad}${key}Handle.sizeDelta = new Vector2(20f, 0f);`, `${pad}var ${key}HandleGraphic = ${key}Handle.gameObject.AddComponent<Image>();`, `${pad}var ${key}Slider = ${key}.gameObject.AddComponent<Slider>();`, `${pad}${key}Slider.targetGraphic = ${key}HandleGraphic;`, `${pad}${key}Slider.fillRect = ${key}Fill;`, `${pad}${key}Slider.handleRect = ${key}Handle;`, `${pad}${key}Slider.minValue = ${minimum};`, `${pad}${key}Slider.maxValue = ${maximum};`, `${pad}${key}Slider.value = ${numberSetting(node.value, 0.5, -1_000_000, 1_000_000)};`);
    } else if (["TextField", "InputField", "TMP_InputField"].includes(node.type)) {
      const isTmp = node.type === "TMP_InputField";
      const inputClass = isTmp ? "global::TMPro.TMP_InputField" : "InputField";
      const textClass = isTmp ? "global::TMPro.TextMeshProUGUI" : "Text";
      const richTextProperty = isTmp ? "richText" : "supportRichText";
      const textParent = isTmp ? `${key}TextViewport` : key;
      const contentTypes = ["Standard", "Autocorrected", "IntegerNumber", "DecimalNumber", "Alphanumeric", "Name", "EmailAddress", "Password", "Pin", "Custom"];
      const contentType = enumSetting(node.attributes.contentType, contentTypes, node.attributes.password?.trim().toLowerCase() === "true" ? "Password" : "Standard");
      const multilineAllowed = ["Standard", "Autocorrected", "Custom"].includes(contentType);
      const lineType = multilineAllowed
        ? enumSetting(node.attributes.lineType, ["SingleLine", "MultiLineSubmit", "MultiLineNewline"], node.attributes.multiline?.trim().toLowerCase() === "true" ? "MultiLineNewline" : "SingleLine")
        : "SingleLine";
      const placeholder = node.attributes["placeholder-text"] ?? "";
      const limit = numberSetting(node.attributes.characterLimit ?? node.attributes["max-length"], 0, 0, 4096);
      const stackedInput = node.components.find(component => canonicalUguiComponent(component) === (isTmp ? "TMP_InputField" : "InputField"));
      lines.push(
        `${pad}var ${key}Image = ${key}.gameObject.AddComponent<Image>();`,
        `${pad}${key}Image.color = ${backgroundColor ?? "new Color(0.08f, 0.11f, 0.15f, 1f)"};`,
        `${pad}var ${key}Input = ${key}.gameObject.AddComponent<${inputClass}>();`,
        `${pad}${key}Input.targetGraphic = ${key}Image;`
      );
      if (isTmp) {
        lines.push(
          `${pad}var ${textParent} = CreateRect(${key}, "Text Viewport");`,
          `${pad}${textParent}.anchorMin = Vector2.zero;`,
          `${pad}${textParent}.anchorMax = Vector2.one;`,
          `${pad}${textParent}.offsetMin = new Vector2(8f, 4f);`,
          `${pad}${textParent}.offsetMax = new Vector2(-8f, -4f);`,
          `${pad}${textParent}.gameObject.AddComponent<RectMask2D>();`,
          `${pad}${key}Input.textViewport = ${textParent};`
        );
      }
      lines.push(
        `${pad}var ${key}TextRect = CreateRect(${textParent}, "Text");`,
        `${pad}${key}TextRect.anchorMin = Vector2.zero;`,
        `${pad}${key}TextRect.anchorMax = Vector2.one;`,
        `${pad}${key}TextRect.offsetMin = ${isTmp ? "Vector2.zero" : "new Vector2(8f, 4f)"};`,
        `${pad}${key}TextRect.offsetMax = ${isTmp ? "Vector2.zero" : "new Vector2(-8f, -4f)"};`,
        `${pad}var ${key}Value = ${key}TextRect.gameObject.AddComponent<${textClass}>();`
      );
      if (isTmp) {
        emitTmpFont(lines, `${key}Value`, node.attributes.fontResource, pad);
        lines.push(`${pad}${key}Value.textWrappingMode = global::TMPro.TextWrappingModes.${lineType === "SingleLine" ? "NoWrap" : "Normal"};`);
      } else {
        lines.push(`${pad}${key}Value.font = GregGeneratedDefaultFont();`);
      }
      lines.push(
        `${pad}${key}Value.color = ${textColor};`,
        `${pad}${key}Value.${richTextProperty} = false;`,
        `${pad}${key}Value.raycastTarget = false;`,
        `${pad}${key}Input.textComponent = ${key}Value;`,
        `${pad}${key}Input.lineType = ${inputClass}.LineType.${lineType};`,
        `${pad}${key}Input.contentType = ${inputClass}.ContentType.${contentType};`,
        `${pad}${key}Input.characterLimit = Mathf.RoundToInt(${limit});`,
        `${pad}${key}Input.readOnly = ${boolSetting(node.attributes.readOnly ?? node.attributes["is-read-only"], false)};`,
        `${pad}${key}Input.interactable = ${boolSetting(node.attributes.interactable ?? stackedInput?.attributes.interactable, true)};`
      );
      if (isTmp) lines.push(`${pad}${key}Input.richText = false;`);
      applyFontSize(`${key}Value`);
      if (placeholder) {
        lines.push(
          `${pad}var ${key}HintRect = CreateRect(${textParent}, "Placeholder");`,
          `${pad}${key}HintRect.anchorMin = ${key}TextRect.anchorMin;`,
          `${pad}${key}HintRect.anchorMax = ${key}TextRect.anchorMax;`,
          `${pad}${key}HintRect.offsetMin = ${key}TextRect.offsetMin;`,
          `${pad}${key}HintRect.offsetMax = ${key}TextRect.offsetMax;`,
          `${pad}var ${key}Hint = ${key}HintRect.gameObject.AddComponent<${textClass}>();`,
          `${pad}${key}Hint.font = ${key}Value.font;`,
          `${pad}${key}Hint.fontSize = ${key}Value.fontSize;`,
          `${pad}${key}Hint.color = new Color(${key}Value.color.r, ${key}Value.color.g, ${key}Value.color.b, ${key}Value.color.a * 0.5f);`,
          `${pad}${key}Hint.${richTextProperty} = false;`,
          `${pad}${key}Hint.raycastTarget = false;`,
          `${pad}${key}Hint.text = ${csString(placeholder)};`,
          `${pad}${key}Input.placeholder = ${key}Hint;`
        );
        if (isTmp) lines.push(`${pad}${key}Hint.textWrappingMode = ${key}Value.textWrappingMode;`);
      }
      const initialText = batchResources && (contentType === "Password" || contentType === "Pin") ? "" : node.value;
      lines.push(
        `${pad}${key}Input.SetTextWithoutNotify(${csString(initialText)});`,
        `${pad}${key}Input.ForceLabelUpdate();`
      );
    } else if (node.type !== "Rect") {
      lines.push(`${pad}// Unity control ${csString(node.type)} needs a custom uGUI implementation.`);
    }
    if (factorySize) {
      const image = node.components.find(component => canonicalUguiComponent(component) === "Image");
      if (image) {
        const variable = `${key}FactoryImage`;
        lines.push(`${pad}var ${variable} = ${key}Control.GetComponent<Image>();`);
        emitImageSettings(lines, variable, image.attributes, pad);
      }
    }
    for (const child of node.children) emit(child, key, depth);
  };
  const canvasRoot = root.type === "Canvas" ? root
    : root.type === "UXML" && root.children.length === 1 && root.children[0].type === "Canvas" ? root.children[0]
    : undefined;
  lines.push("    private RectTransform _generatedRoot;", "", "    private void Awake()", "    {");
  if (!canvasRoot) {
    lines.push("        if (GetComponentInParent<Canvas>() == null)", "        {",
      "            Debug.LogError(\"Attach this generated screen beneath a Canvas.\", this);",
      "            return;", "        }");
  }
  lines.push("        _generatedRoot = BuildLayout(transform, true);", "    }", "",
    "    private RectTransform BuildLayout(Transform parent, bool bindActions)", "    {");
  if (canvasRoot) {
    emit(canvasRoot, "parent", 2, true);
    emitLinks();
    lines.push("        return element1;");
  } else {
    lines.push("        var generatedRoot = CreateRect(parent, \"Generated UI\");",
      "        if (bindActions) _generatedRoot = generatedRoot;",
      "        generatedRoot.anchorMin = Vector2.zero;",
      "        generatedRoot.anchorMax = Vector2.one;",
      "        generatedRoot.offsetMin = Vector2.zero;",
      "        generatedRoot.offsetMax = Vector2.zero;",
      "        var background = generatedRoot.gameObject.AddComponent<Image>();", "        background.color = new Color(0.10f, 0.14f, 0.20f, 1f);",
      "        background.raycastTarget = false;", "        var layout = generatedRoot.gameObject.AddComponent<VerticalLayoutGroup>();",
      "        layout.padding = new RectOffset(20, 20, 20, 20);", "        layout.spacing = 8f;", "        layout.childControlWidth = true;",
      "        layout.childControlHeight = true;", "        layout.childForceExpandWidth = true;", "        layout.childForceExpandHeight = false;");
    for (const child of root.children) emit(child, "generatedRoot", 2);
    emitLinks();
    lines.push("        return generatedRoot;");
  }
  lines.push("    }", "", "    private void OnDestroy()", "    {", "        if (_generatedRoot != null) Destroy(_generatedRoot.gameObject);", "    }");
  lines.push(uguiPrefabAuthoring(className, !canvasRoot, [...customComponents], batchResources));
  lines.push("", "    private static RectTransform CreateRect(Transform parent, string name)", "    {", "        var gameObject = new GameObject(name, typeof(RectTransform));", "        var rect = gameObject.GetComponent<RectTransform>();", "        rect.SetParent(parent, false);", "        return rect;", "    }", "", "    private static Font GregGeneratedDefaultFont()", "    {", "        try", "        {", "            var font = Resources.GetBuiltinResource<Font>(\"LegacyRuntime.ttf\");", "            if (font != null) return font;", "        }", "        catch { }", "        try", "        {", "            return Resources.GetBuiltinResource<Font>(\"Arial.ttf\");", "        }", "        catch { return null; }", "    }");
  lines.push(...handlers, "}", "");
  return lines.join("\n");
}

function uguiPrefabAuthoring(
  className: string, needsCanvas: boolean, customComponents: readonly string[],
  batchResources?: ReadonlyMap<string, ReadonlySet<string>>,
): string {
  const create = needsCanvas
    ? `            var canvas = CreateRect(host.transform, "GregUI Canvas");
            canvas.gameObject.AddComponent<Canvas>().renderMode = RenderMode.ScreenSpaceOverlay;
            canvas.gameObject.AddComponent<GraphicRaycaster>();
            BuildLayout(canvas, false);
            var root = canvas.gameObject;`
    : `            var root = BuildLayout(host.transform, false).gameObject;`;
  const confirm = customComponents.length ? `
        if (!UnityEditor.EditorUtility.DisplayDialog("Bake project components?",
            ${csString("Unity can run editor callbacks for these project components during the bake:\n\n" + customComponents.slice(0, 12).join("\n") +
            (customComponents.length > 12 ? "\n…" : ""))}, "Bake Prefab", "Cancel"))
            return;` : "";
  return `
#if UNITY_EDITOR
    [ContextMenu("GregUI/Bake Editable Prefab")]
    private void BakeEditablePrefab()
    {
        if (UnityEditor.EditorApplication.isPlayingOrWillChangePlaymode || UnityEditor.EditorApplication.isCompiling)
            return;
        var path = UnityEditor.EditorUtility.SaveFilePanelInProject("Bake GregUI Prefab",
            nameof(${className}), "prefab", "Choose where to save the editable uGUI prefab.");
        if (string.IsNullOrEmpty(path)) return;${confirm}
        var asset = BakePrefabAsset(path);
        UnityEditor.Selection.activeObject = asset;
        UnityEditor.EditorGUIUtility.PingObject(asset);
    }

${batchResources ? portablePrefabEntryPoint(className, batchResources) : ""}
    private GameObject BakePrefabAsset(string path)
    {
        var scene = UnityEditor.SceneManagement.EditorSceneManager.NewPreviewScene();
        GameObject host = null;
        try
        {
            host = new GameObject("GregUI Prefab Bake") { hideFlags = HideFlags.HideAndDontSave };
            host.SetActive(false);
            UnityEngine.SceneManagement.SceneManager.MoveGameObjectToScene(host, scene);
${create}
            var asset = UnityEditor.PrefabUtility.SaveAsPrefabAsset(root, UnityEditor.AssetDatabase.GenerateUniqueAssetPath(path));
            if (asset == null) throw new System.InvalidOperationException("Unity could not save the GregUI prefab.");
            return asset;
        }
        finally
        {
            try
            {
                if (host != null && host.scene != scene) DestroyImmediate(host);
            }
            finally { UnityEditor.SceneManagement.EditorSceneManager.ClosePreviewScene(scene); }
        }
    }
#endif
`;
}

function portablePrefabEntryPoint(className: string, resources: ReadonlyMap<string, ReadonlySet<string>>): string {
  const loads = [...resources].flatMap(([type, paths]) => [...paths].map(resource =>
    `        if (Resources.Load<${type}>(${csString(resource)}) == null)
            throw new System.InvalidOperationException(${csString("Missing or incompatible Resources asset: " + resource)});`));
  return `
    public static void BuildPortablePrefab()
    {
        if (!Application.isBatchMode)
            throw new System.InvalidOperationException("Run the portable prefab build in batch mode.");
${loads.join("\n")}
        var host = new GameObject("GregUI Portable Build") { hideFlags = HideFlags.HideAndDontSave };
        try
        {
            host.SetActive(false);
            host.AddComponent<${className}>().BakePrefabAsset("Assets/GregUiPortable.prefab");
            gregCore.UI.Packages.Editor.GregUiPrefabBundleBuilder.BuildFromCommandLine();
        }
        finally { DestroyImmediate(host); }
    }
`;
}

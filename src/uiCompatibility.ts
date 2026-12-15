interface GregUiNode {
  type: string;
  namespaceURI: string;
  attributes: Record<string, string>;
  children: GregUiNode[];
}

const TOOLKIT = "UnityEngine.UIElements";
const PACKAGE = "/Packages/com.gregframework.ui/Runtime";
const SCREEN_STYLES = new Map([
  ["main-menu", "MainMenu.uss"], ["pause-menu", "MainMenu.uss"], ["onboarding", "MainMenu.uss"],
  ["hub-body", "Workspace.uss"], ["greg-hud", "Workspace.uss"],
]);
const ELEMENTS = new Set(["VisualElement", "Label", "Button", "ScrollView", "Image"]);

/** Validate a UXML tree against GregUiLayoutReader and RuntimeThemeBuilder without Unity. */
export function validateGregCoreLayout(input: unknown, sourceLength: unknown, expectedRoot?: string): string[] {
  const issues: string[] = [];
  const issue = (message: string): void => { if (issues.length < 32) issues.push(message); };
  let safetyCount = 0;
  let totalText = 0;

  const readNode = (value: unknown, depth: number): GregUiNode | null => {
    if (!value || typeof value !== "object" || Array.isArray(value) || depth > 64 || ++safetyCount > 2_000) {
      issue("Layout exceeds the Builder's bounded tree limits");
      return null;
    }
    const source = value as Record<string, unknown>;
    if (Object.keys(source).some(key => !["type", "namespaceURI", "attributes", "children"].includes(key))
      || typeof source.type !== "string" || source.type.length > 128 || !/^[A-Za-z_][A-Za-z0-9_.-]*$/.test(source.type)
      || typeof source.namespaceURI !== "string" || source.namespaceURI.length > 256
      || !Array.isArray(source.children) || source.children.length > 384
      || !source.attributes || typeof source.attributes !== "object" || Array.isArray(source.attributes)) {
      issue("Layout contains an invalid element, namespace, attribute map or child list");
      return null;
    }
    const attributes: Record<string, string> = Object.create(null) as Record<string, string>;
    const pairs = Object.entries(source.attributes as Record<string, unknown>);
    if (pairs.length > 128) { issue("An element has too many attributes"); return null; }
    totalText += source.type.length;
    for (const [name, raw] of pairs) {
      if (name.length > 128 || typeof raw !== "string" || raw.length > 16_384) {
        issue("Layout contains an invalid or oversized attribute"); return null;
      }
      totalText += name.length + raw.length;
      attributes[name] = raw;
    }
    if (totalText > 512 * 1024) { issue("Layout exceeds the Builder's bounded text limit"); return null; }
    const children: GregUiNode[] = [];
    for (const child of source.children) {
      if (safetyCount >= 2_000) { issue("Layout exceeds the Builder's 2,000 element limit"); break; }
      if (issues.length >= 32) break;
      const parsed = readNode(child, depth + 1);
      if (parsed) children.push(parsed);
    }
    return { type: source.type, namespaceURI: source.namespaceURI, attributes, children };
  };

  const root = readNode(input, 0);
  if (!root) return issues;
  if (!Number.isInteger(sourceLength) || (sourceLength as number) <= 0 || (sourceLength as number) > 64 * 1024 || (sourceLength as number) < totalText)
    issue("GregCore fullscreen UXML is limited to 64 KB");
  if (root.type.split(":").at(-1) !== "UXML" || root.namespaceURI !== TOOLKIT)
    issue("Root must be a UXML element in UnityEngine.UIElements");

  const rootStyles = root.children.filter(node => node.type.split(":").at(-1) === "Style");
  if (rootStyles.length !== 1 || root.children.filter(node => node.namespaceURI === "" && node.type.split(":").at(-1) === "Style").length !== 1)
    issue("GregCore requires exactly one root Style element");
  for (const style of rootStyles) {
    if (style.namespaceURI !== "" || style.children.length)
      issue("Style must use the unnamespaced Unity element without children");
  }

  const visualNodes: GregUiNode[] = [];
  let readerElementCount = 0;
  const visit = (node: GregUiNode, depth: number): void => {
    if (depth > 24 || ++readerElementCount > 384) {
      issue("Layout exceeds GregCore's depth or element limit");
      return;
    }
    const type = node.type.split(":").at(-1) || node.type;
    if (node.namespaceURI !== TOOLKIT || !ELEMENTS.has(type)) issue(`${type} is outside GregCore's fullscreen element set`);
    for (const [name, value] of Object.entries(node.attributes)) {
      const allowed = ["name", "class", "tooltip"].includes(name)
        || (name === "text" && ["Label", "Button"].includes(type))
        || (name === "icon-image" && type === "Button" && value === "/Packages/com.gregframework.ui/Runtime/Art/language-icon.png")
        || (name === "source" && type === "Image" && [`${PACKAGE}/Art/start-logo.png`, `${PACKAGE}/Art/greg-mark.png`].includes(value))
        || (name === "scale-mode" && type === "Image" && ["ScaleAndCrop", "ScaleToFit"].includes(value))
        || (name === "mode" && type === "ScrollView" && ["Vertical", "Horizontal", "VerticalAndHorizontal"].includes(value))
        || (name === "picking-mode" && ["Position", "Ignore"].includes(value));
      if (name === "scale-mode" && type === "Image" && value === "StretchToFill")
        issue("Unity export requires proportional Image sizing. Use ScaleToFit or ScaleAndCrop");
      else if (!allowed) issue(`${type}.${name} is not accepted by GregCore runtime UXML`);
    }
    if (node.children.length && !["VisualElement", "ScrollView"].includes(type))
      issue(`${type} cannot contain child elements in GregCore fullscreen layouts`);
    if (type !== "Style") visualNodes.push(node);
    if (depth <= 24) for (const child of node.children) {
      if (readerElementCount >= 384) { issue("Layout exceeds GregCore's 384 element limit"); break; }
      if (issues.length >= 32) break;
      visit(child, depth + 1);
    }
  };
  for (const child of root.children) {
    if (child !== rootStyles[0]) visit(child, 1);
    if (readerElementCount >= 384) {
      const remainingVisual = root.children.slice(root.children.indexOf(child) + 1).some(node => node !== rootStyles[0]);
      if (remainingVisual) issue("Layout exceeds GregCore's 384 element limit");
      break;
    }
    if (issues.length >= 32) break;
  }
  if (!visualNodes.length) issue("GregCore requires at least one visual element");

  const named = (name: string): GregUiNode[] => visualNodes.filter(node => node.attributes.name === name);
  const requireNode = (name: string, type: string, parent?: GregUiNode): GregUiNode | null => {
    const matches = named(name);
    if (matches.length !== 1 || matches[0].type.split(":").at(-1) !== type) {
      issue(`Screen requires exactly one ${type} named ${name}`);
      return null;
    }
    const found = matches[0];
    if (parent && !contains(parent, found)) issue(`${name} must be inside ${parent.attributes.name || parent.type}`);
    return found;
  };
  const screenRoots = visualNodes.filter(node => SCREEN_STYLES.has(node.attributes.name));
  if (screenRoots.length > 1) issue("A GregCore layout must contain only one recognized screen root");
  const rootName = screenRoots[0]?.attributes.name;
  if (expectedRoot && rootName !== expectedRoot)
    issue(`This package layout requires the ${expectedRoot} screen`);
  if (!rootName) {
    issue(`Could not identify a GregCore screen. Expected one of: ${Array.from(SCREEN_STYLES.keys()).join(", ")}`);
    return issues;
  }
  const stylePath = `${PACKAGE}/Screens/${SCREEN_STYLES.get(rootName)}`;
  if (rootStyles[0] && rootStyles[0].attributes.src !== stylePath) issue(`Style must reference ${stylePath}`);

  const separate = (a: GregUiNode | null, b: GregUiNode | null) => {
    if (a && b && (contains(a, b) || contains(b, a)))
      issue(`${a.attributes.name} and ${b.attributes.name} must remain in separate branches`);
  };
  if (rootName === "hub-body") {
    const body = requireNode("hub-body", "VisualElement");
    const brand = requireNode("hub-brand", "VisualElement");
    const sidebar = requireNode("SettingsSidebar", "VisualElement", body ?? undefined);
    requireNode("SettingsSidebarScroll", "ScrollView", sidebar ?? undefined);
    const content = requireNode("SettingsContentScroll", "ScrollView", body ?? undefined);
    const header = requireNode("SettingsPageHeader", "VisualElement", body ?? undefined);
    requireNode("SettingsPageTitle", "Label", header ?? undefined);
    separate(brand, body);
    separate(sidebar, content);
    separate(header, content);
  } else if (rootName === "greg-hud") {
    const hud = requireNode("greg-hud", "VisualElement");
    if (hud && (hud.attributes["picking-mode"] !== "Ignore" || hud.children.length ||
        root.children.filter(node => node !== rootStyles[0]).length !== 1 || !root.children.includes(hud)))
      issue("greg-hud must be the only visual root, empty and set to picking-mode Ignore");
  } else if (rootName === "main-menu") {
    const screen = requireNode("main-menu", "VisualElement");
    const scroll = requireNode("screen-scroll", "ScrollView", screen || undefined);
    const actions = requireNode("start-actions", "VisualElement", scroll || undefined);
    const page = requireNode("page-content", "VisualElement", scroll || undefined);
    requireNode("game-status", "Label", screen || undefined);
    requireNode("menu-music", "VisualElement", screen || undefined);
    requireNode("language", "Button", screen || undefined);
    if (actions && page && (contains(actions, page) || contains(page, actions))) issue("Start actions and page-content must remain in separate branches");
    for (const name of ["continue", "new-game", "load-game", "multiplayer", "settings", "mods", "quit"])
      requireNode(name, "Button", actions || undefined);
  } else if (rootName === "pause-menu") {
    const screen = requireNode("pause-menu", "VisualElement");
    const scroll = requireNode("screen-scroll", "ScrollView", screen || undefined);
    const actions = requireNode("pause-actions", "VisualElement", scroll || undefined);
    const page = requireNode("pause-system-content", "VisualElement", scroll || undefined);
    if (actions && page && (contains(actions, page) || contains(page, actions))) issue("Pause actions and system page must remain in separate branches");
    for (const name of ["resume", "save-game", "load-game", "settings", "tutorials", "system", "stock-pause"])
      requireNode(name, "Button", actions || undefined);
  } else {
    const screen = requireNode("onboarding", "VisualElement");
    const scroll = requireNode("screen-scroll", "ScrollView", screen || undefined);
    requireNode("onboarding-video", "Image", scroll || undefined);
    requireNode("onboarding-body", "Label", scroll || undefined);
    requireNode("onboarding-notice", "Label", scroll || undefined);
    for (const name of ["onboarding-ok", "onboarding-skip", "onboarding-stock"])
      requireNode(name, "Button", scroll || undefined);
  }
  return issues;
}

function contains(parent: GregUiNode, target: GregUiNode): boolean {
  for (const child of parent.children) if (child === target || contains(child, target)) return true;
  return false;
}

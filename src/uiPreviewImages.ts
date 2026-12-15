import * as fs from "node:fs";
import * as path from "node:path";
import { isBoundedPng } from "./boundedPng";
import { readThemeArtwork } from "./themeBuildRequest";

// The packaged editor and extension host use the same bounded USS grammar.
const { stylesheetReferences, backgroundReference, inlineBackgroundValue } = require("../../media/ui-styles.js") as {
  backgroundReference(value: string): string | null;
  inlineBackgroundValue(style: string): string | undefined;
  stylesheetReferences(source: string): { backgrounds: string[]; imports: string[]; limited: boolean };
};

export const maxPreviewPngBytes = 512 * 1024;
export const maxPreviewImages = 8;

function inside(root: string, candidate: string): boolean {
  const relative = path.relative(root, candidate);
  return !path.isAbsolute(relative) && relative !== ".." && !relative.startsWith(`..${path.sep}`);
}

async function readWorkspaceFile(root: string, candidate: string, limit: number, extension: string, onLimit?: () => void): Promise<Buffer | undefined> {
  if (!inside(root, candidate)) return undefined;
  const file = await fs.promises.realpath(candidate);
  if (!inside(root, file) || path.extname(file).toLowerCase() !== extension) return undefined;
  const beforeOpen = await fs.promises.lstat(file);
  if (!beforeOpen.isFile() || beforeOpen.size <= 0) return undefined;
  if (beforeOpen.size > limit) { onLimit?.(); return undefined; }
  const handle = await fs.promises.open(file, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0) | (fs.constants.O_NONBLOCK ?? 0));
  try {
    const stat = await handle.stat();
    if (!stat.isFile() || stat.size <= 0 || stat.dev !== beforeOpen.dev || stat.ino !== beforeOpen.ino) return undefined;
    if (stat.size > limit) { onLimit?.(); return undefined; }
    const verifiedPath = await fs.promises.realpath(process.platform === "linux" ? `/proc/self/fd/${handle.fd}` : file);
    if (!inside(root, verifiedPath)) return undefined;
    const verified = await fs.promises.stat(verifiedPath);
    if (verified.dev !== stat.dev || verified.ino !== stat.ino) return undefined;
    const data = Buffer.alloc(stat.size);
    const { bytesRead } = await handle.read(data, 0, data.length, 0);
    return bytesRead === data.length ? data : undefined;
  } finally {
    await handle.close();
  }
}

async function localPackagePath(root: string, project: string, name: string): Promise<string | undefined> {
  if (!/^[a-z0-9][a-z0-9.-]{0,127}$/.test(name)) return undefined;
  const packages = path.join(project, "Packages");
  try {
    const source = await readWorkspaceFile(root, path.join(packages, "manifest.json"), 32 * 1024, ".json");
    if (!source) return undefined;
    const dependencies = JSON.parse(source.toString("utf8"))?.dependencies;
    const value: unknown = dependencies && Object.hasOwn(dependencies, name) ? dependencies[name] : undefined;
    if (typeof value !== "string" || !value.startsWith("file:") || value.length > 256) return undefined;
    const relative = value.slice(5);
    if (!relative || relative.startsWith("/") || /[\\:%?#\x00-\x1f]/.test(relative)) return undefined;
    return path.resolve(packages, relative);
  } catch {
    return undefined;
  }
}

async function resolvePreviewReference(workspacePath: string, documentPath: string, reference: string): Promise<{ root: string; file: string } | undefined> {
  if (reference.length > 256 || /[\\:%?#\x00-\x1f]/.test(reference) || reference.includes("//")) return undefined;
  try {
    const root = await fs.promises.realpath(workspacePath);
    const document = await fs.promises.realpath(documentPath);
    if (!inside(root, document)) return undefined;
    const directory = path.dirname(document);
    const unityPath = reference.match(/^\/?(Assets|Packages)\/(.+)$/);
    let candidate: string | undefined;
    if (unityPath) {
      const [, prefix, asset] = unityPath;
      if (asset.split("/").some(segment => ["", ".", ".."].includes(segment))) return undefined;
      const [packageName, ...packageAsset] = asset.split("/");
      for (let ancestor = directory; inside(root, ancestor); ancestor = path.dirname(ancestor)) {
        if (prefix === "Packages" && path.basename(ancestor) === packageName && packageAsset.length) {
          candidate = path.join(ancestor, ...packageAsset);
          break;
        }
        const version = path.join(ancestor, "ProjectSettings", "ProjectVersion.txt");
        if (await fs.promises.stat(version).then(stat => stat.isFile(), () => false)) {
          const localPackage = prefix === "Packages" && packageAsset.length
            ? await localPackagePath(root, ancestor, packageName) : undefined;
          candidate = localPackage ? path.join(localPackage, ...packageAsset) : path.join(ancestor, prefix, asset);
          break;
        }
        if (ancestor === root) break;
      }
    } else if (!reference.startsWith("/")) candidate = path.resolve(directory, reference);
    if (!candidate || !inside(root, candidate)) return undefined;
    const file = await fs.promises.realpath(candidate);
    return inside(root, file) ? { root, file } : undefined;
  } catch {
    return undefined;
  }
}

export async function resolveLinkedStylesheet(workspacePath: string, documentPath: string, reference: string): Promise<string | undefined> {
  if (!/\.uss$/i.test(reference)) return undefined;
  const resolved = await resolvePreviewReference(workspacePath, documentPath, reference);
  if (!resolved || path.extname(resolved.file).toLowerCase() !== ".uss") return undefined;
  try {
    const info = await fs.promises.lstat(resolved.file);
    if (info.isFile() && info.size <= 512_000) return resolved.file;
  } catch {
    return undefined;
  }
}

function xmlAttributeValue(text: string): string | undefined {
  if (/&(?!amp;|lt;|gt;|quot;|apos;|#(?:[0-9]+|x[0-9a-fA-F]+);)/.test(text)) return undefined;
  const entities: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
  let valid = true;
  const value = text.replace(/\r\n?|[\n\t]/g, " ").replace(/&(amp|lt|gt|quot|apos|#(?:[0-9]+|x[0-9a-fA-F]+));/g, (_, entity: string) => {
    if (!entity.startsWith("#")) return entities[entity];
    const hex = entity.startsWith("#x");
    const point = Number.parseInt(entity.slice(hex ? 2 : 1), hex ? 16 : 10);
    if (!(point === 9 || point === 10 || point === 13 || (point >= 32 && point <= 0xD7FF) ||
      (point >= 0xE000 && point <= 0xFFFD) || (point >= 0x10000 && point <= 0x10FFFF))) {
      valid = false;
      return "";
    }
    return String.fromCodePoint(point);
  });
  return valid ? value : undefined;
}

export function linkedUssReferences(text: string): Set<string> {
  return linkedUxmlReferences(text, "Style", source => /\.uss$/i.test(source));
}

// Collect UXML declarations, skipping comments and refusing DTDs.
function linkedUxmlReferences(text: string, element: "Style" | "Template" | "image", validSource: (source: string) => boolean, rootOnly = true): Set<string> {
  const links = new Set<string>();
  if (text.length > 512_000 || /[\x00-\x08\x0b-\x0c\x0e-\x1f\ufffe\uffff]/.test(text)) return links;
  const stack: Array<{ tag: string; namespaces: ReadonlyMap<string, string> }> = [];
  let nodes = 0;
  const name = /^([A-Za-z_][\w:.-]*)/;
  let rootFound = false;
  const xmlNamespace = "http://www.w3.org/XML/1998/namespace";
  const baseNamespaces = new Map([["xml", xmlNamespace]]);
  const startOfDocument = text.startsWith("\uFEFF") ? 1 : 0;
  for (let index = startOfDocument; index < text.length;) {
    const start = text.indexOf("<", index);
    const data = text.slice(index, start < 0 ? text.length : start);
    if (stack.length === 0 ? !/^[ \t\n\r]*$/.test(data) : data.length > 65_536 || data.includes("]]>") || xmlAttributeValue(data) === undefined)
      return new Set();
    if (start < 0) break;
    const ignored = text.startsWith("<!--", start) ? "-->" : text.startsWith("<![CDATA[", start) ? "]]>" : text.startsWith("<?", start) ? "?>" : null;
    if (ignored) {
      const end = text.indexOf(ignored, start + (ignored === "-->" ? 4 : ignored === "]]>" ? 9 : 2));
      if (end < 0 || (ignored === "]]>" && stack.length === 0) ||
        (ignored === "-->" && (text.slice(start + 4, end).includes("--") || text[end - 1] === "-"))) return new Set();
      if (ignored === "?>") {
        const instruction = text.slice(start + 2, end);
        const target = /^([A-Za-z_][\w:.-]*)(?:[ \t\r\n]|$)/.exec(instruction)?.[1];
        if (!target) return new Set();
        if (target.toLowerCase() === "xml" && (target !== "xml" || start !== startOfDocument || instruction.length > 512 ||
          !/^xml[ \t\r\n]+version[ \t\r\n]*=[ \t\r\n]*(?:"1\.0"|'1\.0')(?:[ \t\r\n]+encoding[ \t\r\n]*=[ \t\r\n]*(?:"[A-Za-z][A-Za-z0-9._-]*"|'[A-Za-z][A-Za-z0-9._-]*'))?(?:[ \t\r\n]+standalone[ \t\r\n]*=[ \t\r\n]*(?:"(?:yes|no)"|'(?:yes|no)'))?[ \t\r\n]*$/.test(instruction)))
          return new Set();
      }
      index = end + ignored.length;
      continue;
    }
    const closing = text[start + 1] === "/";
    const contents = start + (closing ? 2 : 1);
    const tag = name.exec(text.slice(contents, contents + 128))?.[1];
    if (!tag) return new Set();
    let end = contents + tag.length;
    let quote = "";
    for (; end < text.length; end++) {
      const char = text[end];
      if (quote) {
        if (char === quote) quote = "";
      } else if (char === '"' || char === "'") quote = char;
      else if (char === ">") break;
      else if (char === "<") return new Set();
    }
    if (end === text.length) return new Set();
    const qualified = tag.split(":");
    if (qualified.length > 2 || qualified.some(part => !/^[A-Za-z_][\w.-]*$/.test(part))) return new Set();
    const localName = qualified.at(-1);
    const attributes = text.slice(contents + tag.length, end);
    if (closing) {
      if (stack.pop()?.tag !== tag || !/^[ \t\r\n]*$/.test(attributes)) return new Set();
    } else {
      if (stack.length === 0) {
        if (rootFound || localName !== "UXML") return new Set();
        rootFound = true;
      }
      if (stack.length > 64 || ++nodes > 2_000) return new Set();
      let source: string | undefined, inlineStyle: string | undefined;
      const sourceAttribute = element !== "image" ? "src" : localName === "Image" ? "source" : localName === "Button" ? "icon-image" : null;
      let consumed = 0;
      const seen = new Set<string>();
      const declarations = new Map<string, string>();
      // Match complete attributes so a src-like string inside another attribute is ignored.
      const attribute = /[ \t\r\n]+([A-Za-z_][\w:.-]*)[ \t\r\n]*=[ \t\r\n]*(?:"([^"<]*)"|'([^'<]*)')/gy;
      for (let found = attribute.exec(attributes); found; found = attribute.exec(attributes)) {
        if (seen.size >= 128 || seen.has(found[1])) return new Set();
        seen.add(found[1]);
        consumed = attribute.lastIndex;
        const attributeName = found[1];
        const raw = found[2] ?? found[3];
        if (raw.length > 16_384) return new Set();
        const value = xmlAttributeValue(raw);
        if (value === undefined) return new Set();
        if (attributeName === sourceAttribute) source = value;
        if (element === "image" && attributeName === "style") inlineStyle = value;
        if (attributeName === "xmlns" || attributeName.startsWith("xmlns:")) {
          const prefix = attributeName === "xmlns" ? "" : attributeName.slice(6);
          if ((attributeName !== "xmlns" && (!/^[A-Za-z_][\w.-]*$/.test(prefix) || !value)) || prefix === "xmlns" ||
            (prefix === "xml") !== (value === xmlNamespace) || value === "http://www.w3.org/2000/xmlns/") return new Set();
          declarations.set(prefix, value);
        }
      }
      const selfClosing = text[end - 1] === "/";
      const trailer = selfClosing ? /^[ \t\r\n]*\/$/ : /^[ \t\r\n]*$/;
      if (!trailer.test(attributes.slice(consumed))) return new Set();
      const resolvedPrefixes = new Map<string, string | undefined>();
      const resolveNamespace = (prefix: string) => {
        if (resolvedPrefixes.has(prefix)) return resolvedPrefixes.get(prefix);
        let uri = declarations.get(prefix);
        for (let scope = stack.length - 1; uri === undefined && scope >= 0; scope--) uri = stack[scope].namespaces.get(prefix);
        uri ??= baseNamespaces.get(prefix);
        resolvedPrefixes.set(prefix, uri);
        return uri;
      };
      const prefix = qualified.length === 2 ? qualified[0] : "";
      const namespace = resolveNamespace(prefix);
      if ((prefix && !namespace) || (element !== "Style" && stack.length === 0 && namespace && namespace !== "UnityEngine.UIElements")) return new Set();
      const expanded = new Map<string, Set<string>>();
      for (const key of seen) {
        const separator = key.indexOf(":");
        if (separator < 0 || key.startsWith("xmlns:")) continue;
        const keyPrefix = key.slice(0, separator);
        const keyName = key.slice(separator + 1);
        const keyNamespace = resolveNamespace(keyPrefix);
        if (!keyNamespace || !/^[A-Za-z_][\w.-]*$/.test(keyName)) return new Set();
        const names = expanded.get(keyNamespace) ?? new Set<string>();
        if (names.has(keyName)) return new Set();
        names.add(keyName);
        expanded.set(keyNamespace, names);
      }
      if (stack.length > 0 && (!rootOnly || stack.length === 1) &&
        (namespace === "UnityEngine.UIElements" || (!prefix && !namespace))) {
        if ((localName === element || element === "image" && sourceAttribute) && links.size < 16
          && source && source.length <= 256 && validSource(source)) links.add(source);
        if (inlineStyle && links.size < 16 && !["Style", "Template", "AttributeOverrides", "Columns", "Column"].includes(localName ?? "")) {
          const value = inlineBackgroundValue(inlineStyle);
          const background = value && backgroundReference(value);
          if (background && validSource(background)) links.add(background);
        }
      }
      if (!selfClosing) stack.push({ tag, namespaces: declarations });
    }
    index = end + 1;
  }
  return rootFound && stack.length === 0 ? links : new Set();
}

function linkedAssetReference(source: string, extension: ".uxml" | ".uss" | ".tss" | ".png" | ".svg"): string | undefined {
  const projectReference = /^project:(?:\/\/database|\/\/)?(\/(?:Assets|Packages)\/[^?#]+)(?:\?fileID=-?\d+&guid=[0-9a-f]{32}&type=\d+(?:#[^?#]*)?)?$/i.exec(source);
  let filename = source;
  if (projectReference) {
    try { filename = decodeURIComponent(projectReference[1]); }
    catch { return undefined; }
  }
  return filename.toLowerCase().endsWith(extension) ? filename : undefined;
}

type PreviewLink = { source: string; index: number };
type PreviewImage = { data: string } | { svg: string };
type TemplateStylesheet = { text: string; assets: PreviewLink[]; imports: PreviewLink[] };

export interface TemplatePreviewDocument {
  text: string;
  links: PreviewLink[];
  styles: PreviewLink[];
  assets: PreviewLink[];
}

function linkedImageReference(source: string): string | undefined {
  return linkedAssetReference(source, ".png") ?? linkedAssetReference(source, ".svg");
}

function decodePreviewImage(bytes: Buffer, extension: string): PreviewImage | undefined {
  if (extension === ".svg") return { svg: bytes.toString("utf8") };
  return isBoundedPng(bytes, 2048, 2_097_152) ? { data: `data:image/png;base64,${bytes.toString("base64")}` } : undefined;
}

export async function readLinkedTemplates(workspace: string, layoutPath: string, text: string, isCurrent: () => boolean) {
  const { files, stylesheets, assets, limited } = await readLayoutGraph(workspace, layoutPath, text, isCurrent);
  return { files, stylesheets, assets, limited };
}

export async function readLinkedLayoutStyles(workspace: string, layoutPath: string, refs: readonly string[], isCurrent: () => boolean) {
  const { files, stylesheets, assets, stylesheetPaths, limited } = await readLayoutGraph(workspace, layoutPath, "", isCurrent, refs);
  return { roots: files[0]?.styles ?? [], stylesheets, assets, stylesheetPaths, limited };
}

async function readLayoutGraph(workspace: string, layoutPath: string, text: string, isCurrent: () => boolean, rootStyles?: readonly string[]) {
  const canonicalLayout = await fs.promises.realpath(layoutPath);
  const files: TemplatePreviewDocument[] = [{ text: "", links: [], styles: [], assets: [] }];
  const queue = [{ path: canonicalLayout, text, depth: 0 }];
  const indexByPath = new Map([[canonicalLayout, 0]]);
  const stylesheets: TemplateStylesheet[] = [];
  const stylesheetPaths: string[] = [];
  const assets: PreviewImage[] = [];
  let remainingBytes = 512_000;
  let remainingLookups = 24;
  let limited = false;
  const markLimit = () => { limited = true; };
  for (let index = 0; index < queue.length && isCurrent(); index++) {
    const current = queue[index];
    const sources = linkedUxmlReferences(current.text, "Template", source => linkedAssetReference(source, ".uxml") !== undefined);
    if (sources.size && current.depth >= 6) { limited = true; continue; }
    for (const source of sources) {
      if (!isCurrent()) return { files: [], stylesheets: [], assets: [], stylesheetPaths: [], limited };
      if (remainingLookups-- <= 0) { limited = true; break; }
      const reference = linkedAssetReference(source, ".uxml");
      if (!reference) continue;
      const resolved = await resolvePreviewReference(workspace, current.path, reference);
      if (!isCurrent()) return { files: [], stylesheets: [], assets: [], stylesheetPaths: [], limited };
      if (!resolved || path.extname(resolved.file).toLowerCase() !== ".uxml") continue;
      let target = indexByPath.get(resolved.file);
      if (target === undefined) {
        if (files.length >= 9 || remainingBytes === 0) { limited = true; continue; }
        const data = await readWorkspaceFile(resolved.root, resolved.file, remainingBytes, ".uxml", markLimit).catch(() => undefined);
        if (!data) continue;
        remainingBytes -= data.length;
        const templateText = data.toString("utf8").replace(/^\uFEFF/, "");
        target = files.length;
        indexByPath.set(resolved.file, target);
        files.push({ text: templateText, links: [], styles: [], assets: [] });
        queue.push({ path: resolved.file, text: templateText, depth: current.depth + 1 });
      }
      files[index].links.push({ source, index: target });
    }
  }
  const stylesheetIndex = new Map<string, number>();
  let styleBytes = 256_000;
  let styleLookups = 32;
  const cssReference = (source: string) => linkedAssetReference(source, ".uss") ?? linkedAssetReference(source, ".tss");
  const loadStylesheet = async (owner: string, source: string): Promise<number | undefined> => {
    const reference = cssReference(source);
    if (!reference || !isCurrent()) return undefined;
    if (styleLookups <= 0) { limited = true; return undefined; }
    styleLookups--;
    const resolved = await resolvePreviewReference(workspace, owner, reference);
    if (!resolved || !isCurrent()) return undefined;
    const extension = path.extname(reference).toLowerCase();
    if (path.extname(resolved.file).toLowerCase() !== extension) return undefined;
    const existing = stylesheetIndex.get(resolved.file);
    if (existing !== undefined) return existing;
    if (stylesheets.length >= 16 || styleBytes <= 0) { limited = true; return undefined; }
    const data = await readWorkspaceFile(resolved.root, resolved.file, styleBytes, extension, markLimit).catch(() => undefined);
    if (!data) return undefined;
    const index = stylesheets.length;
    styleBytes -= data.length;
    stylesheetIndex.set(resolved.file, index);
    stylesheets.push({ text: data.toString("utf8").replace(/^\uFEFF/, ""), assets: [], imports: [] });
    stylesheetPaths.push(resolved.file);
    return index;
  };

  if (rootStyles) {
    for (const source of rootStyles.slice(0, 8)) {
      const index = await loadStylesheet(canonicalLayout, source);
      if (index !== undefined) files[0].styles.push({ source, index });
    }
    if (rootStyles.length > 8) markLimit();
  }
  // Template styles remain scoped to their UXML attachment.
  for (let index = 1; index < queue.length && isCurrent(); index++) {
    const current = queue[index];
    const sources = linkedUxmlReferences(current.text, "Style", source => cssReference(source) !== undefined, false);
    for (const source of sources) {
      const target = await loadStylesheet(current.path, source);
      if (target !== undefined) files[index].styles.push({ source, index: target });
    }
  }
  const styleBackgrounds: string[][] = [];
  for (let index = 0; index < stylesheets.length && isCurrent(); index++) {
    const stylesheet = stylesheets[index];
    const { backgrounds, imports, limited: importLimit } = stylesheetReferences(stylesheet.text);
    if (importLimit) markLimit();
    styleBackgrounds.push(backgrounds);
    for (const source of imports) {
      const target = await loadStylesheet(stylesheetPaths[index], source);
      if (target !== undefined) stylesheet.imports.push({ source, index: target });
    }
  }
  const imageIndexes = new Map<string, number>();
  let imageBytes = 1_048_576;
  let imageLookups = 32;
  const loadAssets = async (owner: string, refs: Iterable<string>, links: PreviewLink[]) => {
    for (const source of refs) {
      if (!isCurrent()) break;
      if (imageLookups-- <= 0) { limited = true; break; }
      const reference = linkedImageReference(source);
      if (!reference) continue;
      const resolved = await resolvePreviewReference(workspace, owner, reference);
      if (!isCurrent()) break;
      const extension = path.extname(reference).toLowerCase();
      if (!resolved || path.extname(resolved.file).toLowerCase() !== extension) continue;
      let index = imageIndexes.get(resolved.file);
      if (index === undefined) {
        if (assets.length >= 16 || imageBytes <= 0) { limited = true; continue; }
        const limit = Math.min(imageBytes, extension === ".svg" ? 24 * 1024 : maxPreviewPngBytes);
        const bytes = await readWorkspaceFile(resolved.root, resolved.file, limit, extension, markLimit).catch(() => undefined);
        if (!bytes) continue;
        imageBytes -= bytes.length;
        const asset = decodePreviewImage(bytes, extension);
        if (!asset) continue;
        index = assets.length;
        imageIndexes.set(resolved.file, index);
        assets.push(asset);
      }
      links.push({ source, index });
    }
  };
  for (let index = 1; index < queue.length && isCurrent(); index++) {
    const entry = queue[index];
    const refs = linkedUxmlReferences(entry.text, "image", source => linkedImageReference(source) !== undefined, false);
    await loadAssets(entry.path, refs, files[index].assets);
  }
  for (let index = 0; index < stylesheets.length && isCurrent(); index++) {
    const sheet = stylesheets[index];
    await loadAssets(stylesheetPaths[index], styleBackgrounds[index] ?? [], sheet.assets);
  }
  return { files, stylesheets, assets, stylesheetPaths, limited };
}

export async function readPreviewImage(workspacePath: string, documentPath: string, reference: string): Promise<{ data: string } | { svg: string } | undefined> {
  const filename = linkedImageReference(reference);
  if (!filename) return undefined;
  const extension = path.extname(filename).toLowerCase();
  const resolved = await resolvePreviewReference(workspacePath, documentPath, filename);
  if (!resolved) return undefined;
  try {
    const data = await readWorkspaceFile(resolved.root, resolved.file, extension === ".svg" ? 24 * 1024 : maxPreviewPngBytes, extension);
    if (!data) return undefined;
    return decodePreviewImage(data, extension);
  } catch {
    return undefined;
  }
}

const uguiImageExtensions = [".png", ".svg"] as const;

export async function uguiResourceFolders(workspacePath: string, documentPath: string): Promise<string[]> {
  const root = await fs.promises.realpath(workspacePath);
  const document = await fs.promises.realpath(documentPath);
  if (!inside(root, document)) return [];
  const candidates = [path.join(path.dirname(document), "Resources"), path.join(root, "Assets", "Resources")];
  const folders = [];
  for (const candidate of new Set(candidates)) {
    const resources = await fs.promises.realpath(candidate).catch(() => undefined);
    if (resources === candidate && inside(root, resources) &&
      await fs.promises.stat(resources).then(item => item.isDirectory(), () => false)) folders.push(resources);
  }
  return folders;
}

async function resolveUguiImage(folders: string[], reference: string) {
  const segments = reference.split("/");
  if (!reference || reference.length > 256 || /[\\:%?#\x00-\x1f]/.test(reference) ||
    segments.some(segment => !segment || segment.startsWith(".") || segment.trim() !== segment)) return undefined;
  for (const folder of folders) {
    const matches = [];
    for (const extension of uguiImageExtensions) {
      const file = path.join(folder, ...segments) + extension;
      const item = await fs.promises.lstat(file).catch(() => undefined);
      if (item) matches.push({ file, extension, regular: item.isFile() });
    }
    if (!matches.length) continue;
    if (matches.length !== 1 || !matches[0].regular) return undefined;
    const canonical = await fs.promises.realpath(matches[0].file);
    if (canonical !== matches[0].file || !inside(folder, canonical)) return undefined;
    return { ...matches[0], folder };
  }
  return undefined;
}

async function readResolvedUguiImage(match: NonNullable<Awaited<ReturnType<typeof resolveUguiImage>>>) {
  const { file, extension, folder } = match;
  const data = await readWorkspaceFile(folder, file, extension === ".svg" ? 24 * 1024 : maxPreviewPngBytes, extension);
  return data && decodePreviewImage(data, extension);
}

export async function readUguiPreviewImage(workspacePath: string, documentPath: string, reference: string): Promise<PreviewImage | undefined> {
  try {
    const match = await resolveUguiImage(await uguiResourceFolders(workspacePath, documentPath), reference);
    return match && await readResolvedUguiImage(match);
  } catch {
    return undefined;
  }
}

export async function chooseUguiImage(workspacePath: string, documentPath: string, selected: string) {
  const folders = await uguiResourceFolders(workspacePath, documentPath);
  const file = await fs.promises.realpath(selected);
  const extension = uguiImageExtensions.find(candidate => path.extname(file) === candidate);
  const folder = folders.find(candidate => inside(candidate, file));
  if (!extension || !folder) return undefined;
  const reference = path.relative(folder, file).slice(0, -extension.length).split(path.sep).join("/");
  const match = await resolveUguiImage(folders, reference);
  if (match?.file !== file) return undefined;
  return { reference, image: await readResolvedUguiImage(match).catch(() => undefined) };
}


export async function readThemeArtworkPreview(directory: string, workspace: string) {
  const files = await readThemeArtwork(directory, [workspace]);
  const images: Array<{ name: string } & PreviewImage> = [];
  let remaining = 3 * 1024 * 1024;
  for (const [source, bytes] of files) {
    const svg = source.endsWith(".svg");
    const limit = svg ? 24 * 1024 : 2 * 1024 * 1024;
    if (bytes.length > limit || bytes.length > remaining) continue;
    remaining -= bytes.length;
    const name = source.slice(0, -4) + ".png";
    if (svg) images.push({ name, svg: bytes.toString("utf8") });
    else images.push({ name, data: `data:image/png;base64,${bytes.toString("base64")}` });
  }
  return { images, skipped: files.size - images.length };
}

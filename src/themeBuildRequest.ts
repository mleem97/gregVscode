import { constants } from "node:fs";
import { lstat, open, realpath, stat } from "node:fs/promises";
import * as path from "node:path";
import { isBoundedPng } from "./boundedPng";
import { maxSvgBytes } from "./svgRaster";
import { GREGCORE_RUNTIME_SCREENS } from "./uiTemplates";

const files = [...GREGCORE_RUNTIME_SCREENS.map(screen => screen.file), "MainMenu.uss", "Workspace.uss"];
const sourceLimit = 256 * 1024;
const artFileLimit = 8 * 1024 * 1024;
const artTotalLimit = 16 * 1024 * 1024;
const sourceRequestLimit = 4 * 1024 * 1024;
const requestLimit = sourceRequestLimit + Math.ceil(artTotalLimit / 3) * 4 + 1024;
const artSlots = ["start-logo", "start-server-aisle", "greg-mark", "language-icon", "GregUiMonitor"] as const;

interface ThemeBuildRequest {
  sources: Record<string, string>;
  artwork: Record<string, Buffer>;
}

async function readThemeInput(file: string, limit: number, directory?: string): Promise<Buffer> {
  const before = await lstat(file);
  if (!before.isFile() || before.size > limit)
    throw new Error(`Invalid or oversized theme input: ${path.basename(file)}.`);
  const descriptor = await open(file, constants.O_RDONLY | constants.O_NONBLOCK | (constants.O_NOFOLLOW ?? 0));
  try {
    const opened = await descriptor.stat();
    if (!opened.isFile() || opened.size > limit || before.dev !== opened.dev || before.ino !== opened.ino)
      throw new Error(`Invalid or oversized theme input: ${path.basename(file)}.`);
    const current = await realpath(process.platform === "linux" ? `/proc/self/fd/${descriptor.fd}` : file);
    if (directory && path.dirname(current) !== directory)
      throw new Error("Theme files must be in their selected directory.");
    const verified = await stat(current);
    if (opened.dev !== verified.dev || opened.ino !== verified.ino)
      throw new Error(`Theme source changed during export: ${path.basename(file)}.`);
    const buffer = Buffer.alloc(before.size + 1);
    let offset = 0;
    while (offset < buffer.length) {
      const { bytesRead } = await descriptor.read(buffer, offset, buffer.length - offset, offset);
      if (bytesRead === 0) break;
      offset += bytesRead;
    }
    if (offset > before.size) throw new Error(`Theme input grew during export: ${path.basename(file)}.`);
    return buffer.subarray(0, offset);
  } finally { await descriptor.close(); }
}

export async function readThemeText(file: string, limit: number, directory?: string): Promise<string> {
  const raw = await readThemeInput(file, limit, directory);
  return new TextDecoder("utf-8", { fatal: true }).decode(raw);
}

function validateSources(sources: unknown): Record<string, string> {
  if (!sources || typeof sources !== "object" || Object.keys(sources).length !== files.length)
    throw new Error("The theme request must contain the five GregUI screens and both stylesheets.");
  const parts = sources as Record<string, unknown>;
  return Object.fromEntries(files.map(file => {
    const text = Object.hasOwn(parts, file) ? parts[file] : undefined;
    if (typeof text !== "string" || !text.trim() || Buffer.byteLength(text) > sourceLimit || text.includes("\0"))
      throw new Error(`Invalid theme source: ${file}.`);
    return [file, text];
  }));
}

export function preserveThemeTextureSize(metadata: string): string {
  const scale = /^  npotscale: *[0-9]+(?=\r?$)/gim;
  if (!/^TextureImporter:\r?$/m.test(metadata) || [...metadata.matchAll(scale)].length !== 1)
    throw new Error("Missing texture size setting in the GregUI package metadata.");
  return metadata.replace(scale, "  nPOTScale: 0")
    .replace(/^( +maxTextureSize:) *[0-9]+(?=\r?$)/gm, "$1 4096");
}

function validateArt(name: string, image: Buffer): void {
  if (name.endsWith(".svg")) {
    if (!image.length || image.length > maxSvgBytes)
      throw new Error(`Invalid or oversized theme SVG: ${name}.`);
    const source = new TextDecoder("utf-8", { fatal: true }).decode(image);
    if (!source.trim() || source.includes("\0")) throw new Error(`Invalid theme SVG text: ${name}.`);
  } else if (image.length > artFileLimit || !isBoundedPng(image, 4096, 8_388_608)) {
    throw new Error(`Invalid or oversized theme PNG: ${name}. Use a non-animated PNG without compressed metadata.`);
  }
}

async function resolveThemeFolder(folder: string, roots: readonly string[], label: string): Promise<string> {
  const resolved = await realpath(folder);
  if (!roots.some(root => {
    const relative = path.relative(root, resolved);
    return relative !== ".." && !relative.startsWith(".." + path.sep) && !path.isAbsolute(relative);
  })) throw new Error(`Select the ${label} folder inside a trusted workspace.`);
  return resolved;
}

export async function createThemeBuildRequest(
  directory: string, workspaceFolders: readonly string[], artDirectory?: string,
): Promise<string> {
  const roots = await Promise.all(workspaceFolders.map(folder => realpath(folder)));
  const screens = await resolveThemeFolder(directory, roots, "Screens");
  const inputs = await Promise.all(files.map(async file =>
    [file, await readThemeText(path.join(screens, file), sourceLimit, screens)] as const));
  const sources = validateSources(Object.fromEntries(inputs));
  const format = "gregui-theme-build";
  const standard = JSON.stringify({ format, version: 1, sources }) + "\n";
  if (Buffer.byteLength(standard) > sourceRequestLimit) throw new Error("The encoded theme source is too large.");
  if (!artDirectory) return standard;

  const artFiles = await readThemeArtwork(artDirectory, workspaceFolders);
  const artwork = Object.fromEntries([...artFiles].map(([name, data]) => [name, data.toString("base64")]));
  const includesSvg = [...artFiles.keys()].some(name => name.endsWith(".svg"));
  const output = JSON.stringify({ format, version: includesSvg ? 3 : 2, sources, artwork }) + "\n";
  if (Buffer.byteLength(output) > requestLimit) throw new Error("The encoded theme build request is too large.");
  return output;
}

export async function readThemeArtwork(directory: string, workspaceFolders: readonly string[]): Promise<Map<string, Buffer>> {
  const roots = await Promise.all(workspaceFolders.map(folder => realpath(folder)));
  const art = await resolveThemeFolder(directory, roots, "Art");
  const artwork = new Map<string, Buffer>();
  let total = 0;
  for (const slot of artSlots) {
    for (const extension of [".png", ".svg"] as const) {
      const name = slot + extension;
      const isSvg = extension === ".svg";
      const result = await readThemeInput(path.join(art, name), isSvg ? maxSvgBytes : artFileLimit, art)
        .catch((error: NodeJS.ErrnoException) => {
          if (error.code !== "ENOENT") throw error;
          return undefined;
        });
      if (!result) continue;
      if (isSvg && artwork.has(slot + ".png")) throw new Error(`Choose either PNG or SVG for ${slot}.`);
      validateArt(name, result);
      total += result.length;
      if (total > artTotalLimit) throw new Error("Theme artwork exceeds 16 MiB in total.");
      artwork.set(name, result);
    }
  }
  if (!artwork.size) throw new Error("The Art folder does not contain any supported GregCore artwork filenames.");
  return artwork;
}


function rejectDuplicateKeys(validJson: string): void {
  // JSON.parse has already validated the grammar. Walk only structure and string tokens.
  const scopes: Set<string>[] = [];
  for (const match of validJson.matchAll(/"[^"\\]*(?:\\.[^"\\]*)*"|[{}]/g)) {
    const token = match[0];
    if (token === "{") {
      if (scopes.length === 2) throw new Error("Unsupported nesting in theme build request.");
      scopes.push(new Set<string>());
    }
    else if (token === "}") scopes.pop();
    else {
      let end = match.index! + token.length;
      while (" \r\n\t".includes(validJson.charAt(end)) && end < validJson.length) end++;
      if (validJson.charAt(end) !== ":") continue;
      const scope = scopes[scopes.length - 1];
      const key = JSON.parse(token) as string;
      if (scope.has(key)) throw new Error("Duplicate property in theme build request.");
      scope.add(key);
    }
  }
}

export async function readThemeBuildRequest(file: string): Promise<ThemeBuildRequest> {
  const text = await readThemeText(file, requestLimit);
  const request = JSON.parse(text) as unknown;
  rejectDuplicateKeys(text);
  if (!request || typeof request !== "object" || !("format" in request) || request.format !== "gregui-theme-build" ||
    !("version" in request) || !("sources" in request))
    throw new Error("Unsupported GregUI theme build request format.");
  const sources = validateSources(request.sources);
  const artwork: Record<string, Buffer> = {};
  if (request.version === 1 && Object.keys(request).length === 3) {
    if (Buffer.byteLength(text) > sourceRequestLimit) throw new Error("The encoded theme source is too large.");
    return { sources, artwork };
  }
  if ((request.version !== 2 && request.version !== 3) || Object.keys(request).length !== 4 || !("artwork" in request) ||
    !request.artwork || typeof request.artwork !== "object" || Array.isArray(request.artwork))
    throw new Error("Unsupported GregUI theme build request format.");
  const entries = Object.entries(request.artwork);
  if (!entries.length || entries.length > artSlots.length) throw new Error("Invalid theme artwork set.");
  let total = 0;
  const seenSlots = new Set<string>();
  for (const [name, encoded] of entries) {
    const extension = path.extname(name);
    const slot = name.slice(0, -extension.length);
    const isSvg = request.version === 3 && extension === ".svg";
    if ((!isSvg && extension !== ".png") || !artSlots.some(allowed => allowed === slot) || typeof encoded !== "string" ||
      encoded.length > Math.ceil((isSvg ? maxSvgBytes : artFileLimit) / 3) * 4)
      throw new Error("Invalid theme artwork file or size.");
    if (seenSlots.has(slot)) throw new Error(`Choose either PNG or SVG for ${slot}.`);
    seenSlots.add(slot);
    const image = Buffer.from(encoded, "base64");
    if (image.toString("base64") !== encoded) throw new Error(`Invalid theme artwork encoding: ${name}.`);
    validateArt(name, image);
    total += image.length;
    if (total > artTotalLimit) throw new Error("Theme artwork exceeds 16 MiB in total.");
    artwork[name] = image;
  }
  return { sources, artwork };
}

import { randomBytes } from "node:crypto";
import { lstat, readdir, unlink, writeFile } from "node:fs/promises";
import * as path from "node:path";
import { maxSvgBytes, rasterizeSvg } from "./svgRaster";
import { readThemeText } from "./themeBuildRequest";

const assetTypes = new Set([".png", ".jpg", ".jpeg", ".ttf", ".otf", ".asset", ".meta", ".svg"]);
const rasterSize = 1024;

function spriteImporter(): string {
  return `fileFormatVersion: 2
guid: ${randomBytes(16).toString("hex")}
TextureImporter:
  serializedVersion: 13
  mipmaps:
    enableMipMap: 0
    sRGBTexture: 1
  maxTextureSize: ${rasterSize}
  nPOTScale: 0
  textureType: 8
  textureShape: 1
  spriteMode: 1
  spriteMeshType: 0
  spritePixelsToUnits: 100
  spritePivot: {x: 0.5, y: 0.5}
  alphaUsage: 1
  alphaIsTransparency: 1
  platformSettings:
  - serializedVersion: 4
    buildTarget: DefaultTexturePlatform
    maxTextureSize: ${rasterSize}
    textureFormat: -1
    textureCompression: 0
    overridden: 0
  spriteSheet:
    serializedVersion: 2
    sprites: []
    spriteID: ${randomBytes(16).toString("hex")}
`;
}

/** Validate the private staged snapshot before Unity can import it. */
export async function preparePortableResources(directory: string, signal?: AbortSignal): Promise<void> {
  const svgFiles: string[] = [];
  const walk = async (folder: string): Promise<void> => {
    signal?.throwIfAborted();
    if (!(await lstat(folder)).isDirectory()) throw new Error("Choose a regular Resources folder.");
    const entries = await readdir(folder, { withFileTypes: true });
    const files = entries.filter(entry => entry.isFile()).map(entry => entry.name.toLowerCase());
    const names = new Set(files);
    const stems = new Set(files.filter(file => ![".svg", ".meta"].includes(path.extname(file)))
      .map(file => file.slice(0, -path.extname(file).length)));
    const svgs = new Set<string>();
    for (const entry of entries) {
      const file = path.join(folder, entry.name);
      const extension = path.extname(entry.name).toLowerCase();
      if (entry.isDirectory()) await walk(file);
      else if (!entry.isFile() || !assetTypes.has(extension))
        throw new Error(`Unsupported Resources input: ${entry.name}.`);
      else if (extension === ".svg") {
        const stem = entry.name.slice(0, -4).toLowerCase();
        if (stems.has(stem) || names.has(stem + ".png.meta") || svgs.has(stem))
          throw new Error(`An SVG and another Resources asset use the same path: ${entry.name}.`);
        svgs.add(stem);
        svgFiles.push(file);
        if (svgFiles.length > 128) throw new Error("A portable build accepts up to 128 SVG assets.");
      }
    }
  };
  await walk(directory);
  for (const file of svgFiles) {
    signal?.throwIfAborted();
    const png = file.slice(0, -4) + ".png";
    const source = await readThemeText(file, maxSvgBytes);
    await writeFile(png, await rasterizeSvg(source, file, rasterSize, signal), { flag: "wx", signal });
    await writeFile(png + ".meta", spriteImporter(), { flag: "wx" });
    await unlink(file);
    await unlink(file + ".meta").catch((error: NodeJS.ErrnoException) => {
      if (error.code !== "ENOENT") throw error;
    });
  }
}

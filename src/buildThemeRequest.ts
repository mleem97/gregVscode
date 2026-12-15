/** Build-operator CLI. Run with a trusted GregUI package and a reviewed request. */
import { realpath, writeFile } from "node:fs/promises";
import * as path from "node:path";
import { buildPortableBundle } from "./portableBundleBuild";
import { preserveThemeTextureSize, readThemeBuildRequest, readThemeText } from "./themeBuildRequest";
import { rasterizeSvg } from "./svgRaster";
import { unityTargets } from "./unityBundleBuild";

async function main(args: string[]): Promise<void> {
  const [request, packageDirectory, editorPath, platform, outputDirectory] = args;
  const target = unityTargets.find(candidate => candidate.target === platform);
  if (args.length !== 5 || !target)
    throw new Error("Usage: node buildThemeRequest.js REQUEST GREGUI_PACKAGE UNITY Win64|Linux64|OSXUniversal OUTPUT_DIRECTORY");
  const { sources, artwork } = await readThemeBuildRequest(request);
  await buildPortableBundle(packageDirectory, editorPath, target, outputDirectory, "gregcore-runtime-theme", async (_, embedded, signal) => {
    await Promise.all(Object.entries(sources).map(([file, text]) =>
      writeFile(path.join(embedded, "Runtime", "Screens", file), text, "utf8")));
    if (Object.keys(artwork).length) {
      const directory = await realpath(path.join(embedded, "Runtime", "Art"));
      for (const [file, data] of Object.entries(artwork)) {
        signal.throwIfAborted();
        const isSvg = file.endsWith(".svg");
        const imagePath = path.join(directory, isSvg ? file.slice(0, -4) + ".png" : file);
        const metadataPath = imagePath + ".meta";
        const metadata = await readThemeText(metadataPath, 64 * 1024, directory);
        const image = isSvg ? await rasterizeSvg(data, file, 2048, signal) : data;
        await writeFile(metadataPath, preserveThemeTextureSize(metadata), { signal });
        await writeFile(imagePath, image, { signal });
      }
    }
    return { type: "theme" };
  });
}

if (require.main === module) {
  void main(process.argv.slice(2)).catch(error => {
    console.error(error instanceof Error ? error.message : "GregUI build failed.");
    process.exitCode = 1;
  });
}

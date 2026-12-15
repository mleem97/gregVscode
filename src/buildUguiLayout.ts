/** Build-operator CLI. Use reviewed layout and resource files. */
import { writeFile } from "node:fs/promises";
import * as path from "node:path";
import { buildPortableBundle, copyTrustedAssets } from "./portableBundleBuild";
import { preparePortableResources } from "./portableSvg";
import { readThemeText } from "./themeBuildRequest";
import { generatePortablePrefab } from "./uiExport";
import { unityTargets } from "./unityBundleBuild";

async function main(args: string[]): Promise<void> {
  const [layout, packageDirectory, editorPath, platform, outputDirectory, id, resources] = args;
  const target = unityTargets.find(candidate => candidate.target === platform);
  if ((args.length !== 6 && args.length !== 7) || !target || !/^[a-z0-9][a-z0-9_-]{0,63}$/.test(id) || id.trim() !== id)
    throw new Error("Usage: node buildUguiLayout.js LAYOUT GREGUI_PACKAGE UNITY Win64|Linux64|OSXUniversal OUTPUT_DIRECTORY ID [RESOURCES_DIRECTORY]");
  const code = generatePortablePrefab(await readThemeText(layout, 512_000));
  if (code.length > 512_000) throw new Error("Generated C# exceeds the 512 KB limit.");
  await buildPortableBundle(packageDirectory, editorPath, target, outputDirectory, id + ".bundle", async (project, _, signal) => {
    const assets = path.join(project, "Assets");
    if (resources) {
      const stagedResources = path.join(assets, "Resources");
      await copyTrustedAssets(resources, stagedResources);
      await preparePortableResources(stagedResources, signal);
    }
    await writeFile(path.join(assets, "GregGenerated_Portable_Ugui_Screen.cs"), code);
    return { type: "prefab", bakePortable: true, assetPath: "Assets/GregUiPortable.prefab", output: path.join(project, id + ".bundle") };
  });
}

if (require.main === module) {
  void main(process.argv.slice(2)).catch(error => {
    console.error(error instanceof Error ? error.message : "GregUI build failed.");
    process.exitCode = 1;
  });
}

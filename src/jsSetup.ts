import * as fs from "node:fs";
import * as path from "node:path";

function createIfMissing(file: string, create: () => void): boolean {
  try {
    create();
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    if (!fs.lstatSync(file).isFile()) {
      throw new Error(`Expected a regular file: ${path.basename(file)}`);
    }
    return false;
  }
}

export function setupJsFiles(dir: string, bundledDeclaration: string): string {
  const declaration = path.join(dir, "greg.d.ts");
  const config = path.join(dir, "jsconfig.json");
  const createdDeclaration = createIfMissing(declaration, () =>
    fs.copyFileSync(bundledDeclaration, declaration, fs.constants.COPYFILE_EXCL)
  );
  const createdConfig = createIfMissing(config, () =>
    fs.writeFileSync(
      config,
      JSON.stringify(
        {
          compilerOptions: { target: "es2020", allowJs: true, checkJs: false },
          include: ["*.js", "greg.d.ts"],
        },
        null,
        2
      ) + "\n",
      { encoding: "utf8", flag: "wx" }
    )
  );
  const declarationMessage = createdDeclaration
    ? "Created greg.d.ts."
    : "Kept existing greg.d.ts.";
  return createdConfig
    ? `${declarationMessage} Created jsconfig.json.`
    : `${declarationMessage} Kept existing jsconfig.json. Check that it includes greg.d.ts.`;
}

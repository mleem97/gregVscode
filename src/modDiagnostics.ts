/** Source hints for the Data Center mod profile. No project loading or compilation. */
export interface ModIssue {
  code: string;
  source: string;
  message: string;
  start: number;
  end: number;
}

const rules = [
  [
    "GL001",
    "Unity",
    /\bQualitySettings\s*\.\s*(SetQualityLevel)\s*\(/dg,
    "Global quality changes override the game's settings. Change individual options and restore them on unload.",
  ],
  [
    "GL002",
    "IL2CPP",
    /\bvoid\s+(OnGUI)\s*\(\s*\)/dg,
    "A MonoBehaviour OnGUI message can be stripped from IL2CPP builds. Use a GregUI gameplay surface or register a settings panel in the F1 workspace.",
  ],
  [
    "GL006",
    "gregCore",
    /\b(GregModActivationService)\s*\./dg,
    "Mod activation belongs to gregCore. Ask the user to activate the mod in the Mod Hub.",
  ],
  [
    "GM101",
    "MelonLoader",
    /\boverride\s+void\s+(OnApplicationStart)\s*\(/dg,
    "Use OnInitializeMelon for initialization after MelonLoader has registered the mod.",
  ],
  [
    "GM102",
    "gregCore",
    /\boverride\s+void\s+(OnUpdate)\s*\(\s*\)/dg,
    "GregMod.OnUpdate requires a float deltaTime parameter.",
  ],
  [
    "GM103",
    "Harmony",
    /\[\s*(?:HarmonyLib\s*\.\s*)?HarmonyPrefix(?:Attribute)?\s*\]\s*(?:(?:private|public|protected|internal|static|unsafe|async)\s+)*(int|float|string|double|long|Task)\s+\w+\s*\(/dg,
    "A Harmony prefix must return void or bool. Return false only to skip the original method.",
  ],
  [
    "GM105",
    "IL2CPP",
    /\bnew\s+(?:UnityEngine\.UIElements\.)?(DropdownField|PopupField)\s*[(<]/dg,
    "The Data Center 27202006 IL2CPP interop assembly could not resolve PopupField<T>. Use the gregCore selection control or verify the target build.",
  ],
  [
    "GM104",
    "IL2CPP",
    /\b(?:new\s+(?:System\.Reflection\.Emit\.)?)(DynamicMethod)\s*\(/dg,
    "DynamicMethod needs runtime code generation. Check which runtime executes this code. An IL2CPP player cannot emit IL, while the managed loader may support it.",
  ],
] as const;

// Mask literal and comment contents without changing UTF-16 offsets. Never run
// expressions or load an assembly from a workspace while typing.
function mask(text: string): string {
  const opening = /\/\/|\/\*|"{3,}|@"|"|'/g;
  const masked: string[] = [];
  let last = 0;
  for (const match of text.matchAll(opening)) {
    const start = match.index;
    if (start < last) continue;
    const token = match[0];
    let end = start + token.length;
    if (token === "//") {
      while (end < text.length && text[end] !== "\n") end++;
    } else if (token === "/*" || token.length >= 3) {
      const close = token === "/*" ? "*/" : token;
      const at = text.indexOf(close, end);
      end = at < 0 ? text.length : at + close.length;
    } else {
      const verbatim = token === '@"';
      while (end < text.length) {
        const c = text[end++];
        if (!verbatim && c === "\\") end++;
        else if (verbatim && c === '"' && text[end] === '"') end++;
        else if (c === token.at(-1) || (!verbatim && c === "\n")) break;
      }
    }
    masked.push(text.slice(last, start), " ".repeat(end - start));
    last = end;
  }
  return masked.join("") + text.slice(last);
}

export function inspectMod(text: string): ModIssue[] {
  if (text.length > 512_000) return [];
  const code = mask(text);
  const hits: ModIssue[] = [];
  for (const [id, source, pattern, message] of rules) {
    for (const match of code.matchAll(pattern)) {
      const start = match.indices![1][0];
      if (
        id === "GL002" &&
        /\boverride\s+void\s+$/.test(code.slice(Math.max(0, start - 80), start))
      )
        continue;
      if (id === "GM102") {
        // Only check the nearest class, never flag MelonMod.OnUpdate().
        const owner = code
          .slice(Math.max(0, start - 8192), start)
          .lastIndexOf("class ");
        if (
          owner < 0 ||
          !/^class\s+\w+\s*:\s*(?:[\w.]+\.)?GregMod\b/.test(
            code.slice(Math.max(0, start - 8192) + owner, start),
          )
        )
          continue;
      }
      hits.push({
        code: id,
        source,
        message,
        start,
        end: start + match[1].length,
      });
      if (hits.length === 200) return hits;
    }
  }
  return hits.sort((a, b) => a.start - b.start);
}

/** Only inspect opening tags. Keep offsets intact through comments and CDATA. */
export function inspectUxml(text: string): ModIssue[] {
  const clean = text.replace(
    /<!--[\s\S]*?(?:-->|$)|<!\[CDATA\[[\s\S]*?(?:\]\]>|$)/g,
    (part) => " ".repeat(part.length),
  );
  return Array.from(
    clean.matchAll(
      /<(?:ui:|UnityEngine\.UIElements\.)?(DropdownField|PopupField)(?=[\s/>])/g,
    ),
    (match) => {
      const start = match.index + match[0].indexOf(match[1]);
      return {
        start,
        end: start + match[1].length,
        source: "GregUI",
        code: "GM105",
        message:
          "PopupField<T> was unavailable in the tested Data Center IL2CPP build. Use a gregCore selection control.",
      };
    },
  ).slice(0, 200);
}

const runtimeRules = [
  [
    "GR201",
    "gregCore",
    /(?:Doctor:\s*|"Status"\s*:\s*")(UNSUPPORTED_GAME_BUILD)/g,
    "gregCore does not recognize this build. Check the game fingerprint and install a matching reviewed hook manifest before enabling mods.",
  ],
  [
    "GR202",
    "MelonLoader",
    /\[MelonLoader\.Bootstrap\][^\n]*?(Failed to load NativeHost|Wine has disabled mscoree)/g,
    "Managed mod initialization failed. Check the loader's .NET runtime and restore normal mscoree resolution under Wine.",
  ],
  [
    "GR203",
    "Harmony",
    /\b(HarmonyException|Undefined target method for patch method)\b/g,
    "Check the patch target against this game version and the generated IL2CPP parameter types.",
  ],
  [
    "GR204",
    "IL2CPP",
    /\b(GREG_UI_PROBE TYPEFAIL|TypeLoadException|MissingMethodException)\b/g,
    "Compare the referenced type or method with the current interop assembly. Check for stripping or stale references.",
  ],
] as const;

export function inspectRuntime(text: string): ModIssue[] {
  const hits: ModIssue[] = [];
  for (const [code, source, pattern, message] of runtimeRules) {
    for (const m of text.matchAll(pattern)) {
      const start = m.index + m[0].indexOf(m[1]);
      hits.push({ code, source, message, start, end: start + m[1].length });
      if (hits.length === 200) return hits;
    }
  }
  return hits;
}

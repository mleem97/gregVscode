# Development — gregVscode

The image preview file reader is scoped to the trusted workspace that owns the
layout. On Linux the opened descriptor is checked through `/proc/self/fd`
before reading. On other hosts it compares pre-open and post-open file
identity and path. Concurrent replacement of ancestor directories during
the non-Linux check remains unverified.

Linked USS attachment validates the root link and rechecks the canonical file
before opening and saving. Whether VS Code's path-based open or save can follow
an ancestor directory replacement between that check and the operation remains
unverified.

## Prereqs

Use Node 26 and npm for the tests (including module.registerHooks). Packaging also requires Git, the .NET 8 SDK and runtime, and network access to restore the pinned GregLint source and packages.

```bash
npm ci --ignore-scripts
```

## Build / test / package

```bash
npm test        # tsc compile + node --test out/test/ (offline)
npm run coverage # c8 text, JSON summary and HTML for src and media
npm run coverage:strict # fail if any total is below 100%
npm run package # vsce package -> gregcore-vscode-<version>.vsix
```

Node tests mock VS Code and use jsdom for the Builder. The coverage report
includes the extension host implementation, CLI entry points and webview
scripts. It excludes dependencies and tests. Unity and game runs are separate
acceptance checks and do not contribute to this percentage.

For a real host check, install the VSIX in an isolated profile, then run
VS Code with the same profile and extensions directory and these arguments
from the repository root in an empty test workspace.

```bash
code --new-window --extensionDevelopmentPath="$PWD/scripts/host" \
  --extensionTestsPath="$PWD/scripts/host/check.cjs"
```

For isolated theme and portable prefab builds, use Unity 6000.4.12f1 or
6000.6.12f1 with Win64 build support. Verify the theme loads in a test copy
of the game and check the Doctor status before gameplay testing. A successful
bundle build alone cannot establish compatibility with a game's hook manifest.

The GregUI webview lives in `media/`. Its bridge covers preview, validation,
export and explicit saves. Keep a strict
CSP, use DOM text APIs for document content, cap imported XML size/depth, and
reject saves when the editor document version changed since the layout opened.
The UI preview is structural; Unity remains the renderer and runtime exporter.

The files in `templates/gregui-runtime/` are snapshots of the named UXML
files in `com.gregframework.ui/Runtime/Screens/`. Refresh them alongside
the screen and stylesheet checks when updating the supported GregUI package.
The host runs one source validator for the live preview and the explicit check.

The game-bundle build command runs Unity as a separate process with fixed
entry points and literal arguments. Test both output types with the matching
editor and close any other Unity instance using the same project. Unity
launch and build logs are local to the extension storage. A prefab build is
staged there until the target and output are verified. Cancellation stops
the Unity process and its process group on Unix. On Windows the extension
stops Unity itself. Project-specific workers may outlive that process.

## Debug the extension

Open this folder in VS Code, press F5 (a stock launch config works:
type `extensionHost`, request `launch`, `runtimeExecutable` default).
Use an Extension Development Host with a Lua/JS test workspace.

## Publish checklist

1. `VERSION` + `package.json` version moved together.
2. `CHANGELOG.md` Unreleased entry written.
3. `npm test` green, `npm run package` clean (no vsce warnings except
   the known punycode deprecation).
4. Publish via Marketplace (manual upload or `vsce publish`), then tag
   `v<version>` on the release commit.

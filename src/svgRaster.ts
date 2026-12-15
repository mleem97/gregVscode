import { execFile } from "node:child_process";
import * as path from "node:path";
import { isBoundedPng } from "./boundedPng";

export const maxSvgBytes = 256 * 1024;

export async function rasterizeSvg(source: string | Buffer, file: string, maxEdge: number, signal?: AbortSignal): Promise<Buffer> {
  const renderer = process.env.GREGUI_RSVG_CONVERT || "/usr/bin/rsvg-convert";
  if (!path.isAbsolute(renderer)) throw new Error("GREGUI_RSVG_CONVERT must be an absolute executable path.");
  // stdin gives librsvg no base file for resolving external documents.
  const png = await new Promise<Buffer>((resolve, reject) => {
    const child = execFile(renderer, ["--format", "png", "--keep-aspect-ratio", "--width", String(maxEdge),
      "--height", String(maxEdge), "-"], {
      encoding: "buffer", signal, timeout: 8_000, killSignal: "SIGKILL", maxBuffer: 8 * 1024 * 1024, windowsHide: true,
    }, (error, stdout, stderr) => {
      if (signal?.aborted) reject(signal.reason);
      else if (error?.code === "ENOENT")
        reject(new Error("SVG assets require rsvg-convert on the build host. Set GREGUI_RSVG_CONVERT to its absolute path."));
      else if (error)
        reject(new Error(`Could not rasterize ${path.basename(file)}: ${stderr.toString().trim().slice(0, 400) || error.message}`));
      else resolve(stdout);
    });
    child.stdin?.on("error", error => {
      if ((error as NodeJS.ErrnoException).code !== "EPIPE" && !signal?.aborted) reject(error);
    });
    child.stdin?.end(source);
  });
  if (!isBoundedPng(png, maxEdge, maxEdge * maxEdge))
    throw new Error(`Invalid or oversized PNG output for ${path.basename(file)}.`);
  return png;
}

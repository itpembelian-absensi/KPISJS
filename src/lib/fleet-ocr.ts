import { execFile } from "child_process";
import { promisify } from "util";
import fs from "fs";
import path from "path";
import { parseReports } from "./fleet-rekap";

const execFileAsync = promisify(execFile);
const SCRIPT = path.join(process.cwd(), "src", "lib", "fleet-ocr.ps1");
const CLOCK_SCRIPT = path.join(process.cwd(), "src", "lib", "fleet-clock.ps1");

export async function ocrImage(imagePath: string): Promise<string> {
  const prepared = await prepareImage(imagePath);
  const source = prepared || imagePath;
  try {
    const text = await readImageText(source, imagePath);
    const corner = await readCornerClock(source);
    if (!corner) return text;
    return `${text}\n${corner}`;
  } finally {
    if (prepared) await fs.promises.unlink(prepared).catch(() => undefined);
  }
}

async function readImageText(imagePath: string, originalPath = imagePath): Promise<string> {
  if (await hasCommand("tesseract")) return readWithTesseract(imagePath, originalPath);
  if (process.platform === "win32") return readWithWindowsOcr(imagePath);
  throw new Error(
    "Mesin baca gambar belum terpasang di server. Pasang Tesseract, lalu kirim gambarnya lagi.",
  );
}

function ocrScore(text: string): number {
  const row = parseReports(text, "ocr")[0];
  if (!row) return 0;
  return [row.reportDate, row.reportTime, row.plate, row.driver].filter(Boolean).length;
}

async function readWithTesseract(imagePath: string, originalPath: string): Promise<string> {
  const plan: Array<[string, string[]]> = [
    [imagePath, ["-l", "ind+eng", "--psm", "6"]],
    [imagePath, ["-l", "ind+eng", "--psm", "4"]],
  ];
  if (originalPath !== imagePath) {
    plan.push([originalPath, ["-l", "ind+eng", "--psm", "6"]]);
  }
  plan.push([imagePath, ["-l", "eng", "--psm", "6"]]);
  let best = "";
  let bestScore = -1;
  let lastError = "Gambar tidak terbaca.";
  for (const [file, args] of plan) {
    try {
      const { stdout } = await execFileAsync(
        "tesseract",
        [file, "stdout", ...args],
        { timeout: 25000, windowsHide: true, maxBuffer: 2_000_000 },
      );
      const text = stdout.replace(/^\uFEFF/, "").trim();
      if (!text) continue;
      const score = ocrScore(text);
      if (score > bestScore || (score === bestScore && text.length > best.length)) {
        best = text;
        bestScore = score;
      }
      if (bestScore >= 4) return best;
    } catch (error) {
      lastError = error instanceof Error ? error.message : lastError;
    }
  }
  if (best) return best;
  throw new Error(lastError);
}

async function readWithWindowsOcr(imagePath: string): Promise<string> {
  const { stdout } = await execFileAsync(
    "powershell.exe",
    [
      "-NoProfile",
      "-NonInteractive",
      "-ExecutionPolicy",
      "Bypass",
      "-File",
      SCRIPT,
      "-ImagePath",
      imagePath,
    ],
    {
      timeout: 45000,
      windowsHide: true,
      maxBuffer: 2_000_000,
    },
  );
  return stdout.replace(/^\uFEFF/, "").trim();
}

async function readCornerClock(imagePath: string): Promise<string> {
  if (await hasCommand("tesseract")) {
    const fromLayout = await clockFromTesseractLayout(imagePath);
    if (fromLayout) return fromLayout;
  }
  const cropPath = `${imagePath}.clock.png`;
  try {
    if (await hasImageMagick()) {
      await cropWithImageMagick(imagePath, cropPath);
    } else if (process.platform === "win32") {
      await execFileAsync(
        "powershell.exe",
        [
          "-NoProfile",
          "-NonInteractive",
          "-ExecutionPolicy",
          "Bypass",
          "-File",
          CLOCK_SCRIPT,
          "-ImagePath",
          imagePath,
          "-OutPath",
          cropPath,
        ],
        { timeout: 20000, windowsHide: true },
      );
    } else {
      return "";
    }
    if (await hasCommand("tesseract")) {
      const { stdout } = await execFileAsync(
        "tesseract",
        [cropPath, "stdout", "-l", "eng", "--psm", "7"],
        { timeout: 20000, windowsHide: true, maxBuffer: 200_000 },
      );
      return clockFromCorner(stdout);
    }
    return clockFromCorner(await readWithWindowsOcr(cropPath));
  } catch {
    return "";
  } finally {
    await fs.promises.unlink(cropPath).catch(() => undefined);
  }
}

async function prepareImage(imagePath: string): Promise<string> {
  if (!(await hasImageMagick())) return "";
  const outPath = `${imagePath}.prep.png`;
  try {
    await runMagick([
      imagePath,
      "-colorspace",
      "Gray",
      "-resize",
      "220%",
      "-contrast-stretch",
      "1%x1%",
      "-sharpen",
      "0x1",
      outPath,
    ]);
    return outPath;
  } catch {
    await fs.promises.unlink(outPath).catch(() => undefined);
    return "";
  }
}

async function clockFromTesseractLayout(imagePath: string): Promise<string> {
  try {
    const { stdout } = await execFileAsync(
      "tesseract",
      [imagePath, "stdout", "tsv", "-l", "eng", "--psm", "11"],
      { timeout: 30000, windowsHide: true, maxBuffer: 4_000_000 },
    );
    const words: Array<{ left: number; top: number; text: string }> = [];
    let maxRight = 0;
    let maxBottom = 0;
    for (const row of stdout.split(/\n/).slice(1)) {
      const cols = row.split("\t");
      if (cols.length < 12) continue;
      const left = Number(cols[6]);
      const top = Number(cols[7]);
      const width = Number(cols[8]);
      const height = Number(cols[9]);
      const text = cols.slice(11).join(" ").trim();
      if (!text || !Number.isFinite(left) || !Number.isFinite(top)) continue;
      maxRight = Math.max(maxRight, left + (Number.isFinite(width) ? width : 0));
      maxBottom = Math.max(maxBottom, top + (Number.isFinite(height) ? height : 0));
      words.push({ left, top, text });
    }
    if (!words.length || maxRight < 1 || maxBottom < 1) return "";
    const corner = words
      .filter((word) => word.left >= maxRight * 0.55 && word.top >= maxBottom * 0.72)
      .sort((a, b) => a.top - b.top || a.left - b.left);
    const groups: Array<{ top: number; parts: string[] }> = [];
    for (const word of corner) {
      const group = groups.find((item) => Math.abs(item.top - word.top) < 18);
      if (group) group.parts.push(word.text);
      else groups.push({ top: word.top, parts: [word.text] });
    }
    return clockFromCorner(groups.map((group) => group.parts.join(" ")).join("\n"));
  } catch {
    return "";
  }
}

async function hasImageMagick(): Promise<boolean> {
  if (await hasCommand("magick")) return true;
  return process.platform !== "win32" && (await hasCommand("convert"));
}

async function runMagick(args: string[]) {
  const command = (await hasCommand("magick")) ? "magick" : "convert";
  await execFileAsync(command, args, { timeout: 20000, windowsHide: true });
}

async function cropWithImageMagick(imagePath: string, cropPath: string) {
  const size = await imageSize(imagePath);
  const crop = size
    ? (() => {
        const w = Math.max(40, Math.round(size.width * 0.22));
        const h = Math.max(24, Math.round(size.height * 0.08));
        const x = Math.max(0, size.width - w - Math.round(size.width * 0.08));
        const y = Math.max(0, size.height - h - Math.round(size.height * 0.04));
        return `${w}x${h}+${x}+${y}`;
      })()
    : null;
  await runMagick(
    crop
      ? [imagePath, "-crop", crop, "+repage", "-resize", "400%", "-colorspace", "Gray", "-threshold", "80%", cropPath]
      : [
          imagePath,
          "-gravity",
          "SouthEast",
          "-crop",
          "22%x8%+0+0",
          "+repage",
          "-resize",
          "400%",
          "-colorspace",
          "Gray",
          "-threshold",
          "80%",
          cropPath,
        ],
  );
}

async function imageSize(
  imagePath: string,
): Promise<{ width: number; height: number } | null> {
  try {
    const command = (await hasCommand("magick")) ? "magick" : "convert";
    const args =
      command === "magick"
        ? ["identify", "-format", "%w %h", imagePath]
        : [imagePath, "-format", "%w %h", "info:"];
    const { stdout } = await execFileAsync(command, args, {
      timeout: 10000,
      windowsHide: true,
    });
    const [width, height] = stdout.trim().split(/\s+/).map(Number);
    if (!width || !height) return null;
    return { width, height };
  } catch {
    return null;
  }
}

function clockFromCorner(text: string): string {
  const lines = text
    .split(/\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  for (const line of lines.reverse()) {
    const direct = /([01]?\d|2[0-3])[.:\s]+([0-5]\d)/.exec(line);
    if (direct && Number(direct[1]) <= 23 && Number(direct[2]) <= 59) {
      return `${String(Number(direct[1])).padStart(2, "0")}.${direct[2]}`;
    }
    const digits = line.replace(/\D/g, "");
    if (digits.length === 4) {
      const hour = Number(digits.slice(0, 2));
      const minute = digits.slice(2);
      if (hour <= 23 && Number(minute) <= 59) {
        return `${String(hour).padStart(2, "0")}.${minute}`;
      }
    }
  }
  return "";
}

async function hasCommand(command: string): Promise<boolean> {
  try {
    await execFileAsync(process.platform === "win32" ? "where" : "which", [command], {
      timeout: 4000,
      windowsHide: true,
    });
    return true;
  } catch {
    return false;
  }
}

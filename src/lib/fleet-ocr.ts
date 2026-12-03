import { execFile } from "child_process";
import { promisify } from "util";
import path from "path";

const execFileAsync = promisify(execFile);
const SCRIPT = path.join(process.cwd(), "src", "lib", "fleet-ocr.ps1");

export async function ocrImage(imagePath: string): Promise<string> {
  if (await hasCommand("tesseract")) {
    return readWithTesseract(imagePath);
  }
  if (process.platform === "win32") {
    return readWithWindowsOcr(imagePath);
  }
  throw new Error(
    "Mesin baca gambar belum terpasang di server. Pasang Tesseract, lalu kirim gambarnya lagi.",
  );
}

async function readWithTesseract(imagePath: string): Promise<string> {
  const attempts = [
    ["-l", "ind+eng", "--psm", "4"],
    ["-l", "eng", "--psm", "6"],
  ];
  let lastError = "Gambar tidak terbaca.";
  for (const args of attempts) {
    try {
      const { stdout } = await execFileAsync(
        "tesseract",
        [imagePath, "stdout", ...args],
        { timeout: 60000, windowsHide: true, maxBuffer: 2_000_000 },
      );
      const text = stdout.replace(/^\uFEFF/, "").trim();
      if (text) return text;
    } catch (error) {
      lastError = error instanceof Error ? error.message : lastError;
    }
  }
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

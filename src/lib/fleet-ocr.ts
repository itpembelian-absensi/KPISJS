import { execFile } from "child_process";
import { promisify } from "util";
import path from "path";

const execFileAsync = promisify(execFile);
const SCRIPT = path.join(process.cwd(), "src", "lib", "fleet-ocr.ps1");

export async function ocrImage(imagePath: string): Promise<string> {
  if (process.platform !== "win32") {
    throw new Error(
      "Baca gambar hanya tersedia di Windows. Tempel teks laporannya.",
    );
  }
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

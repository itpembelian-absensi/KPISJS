/** Profil job list berwaktu: hanya karyawan tertentu, saat ini Afriyani. */

export const JOB_LIST_PRIORITIES = ["Rendah", "Sedang", "Tinggi"] as const;
export type JobListPriority = (typeof JOB_LIST_PRIORITIES)[number];

const MONTHS_ID: Record<string, string> = {
  januari: "01",
  februari: "02",
  maret: "03",
  april: "04",
  mei: "05",
  juni: "06",
  juli: "07",
  agustus: "08",
  september: "09",
  oktober: "10",
  november: "11",
  desember: "12",
};

function norm(value: string): string {
  return value.toLowerCase().replace(/\s+/g, " ").trim();
}

/** Field jam, unit, dan prioritas hanya untuk Afriyani Endah Gunarti. */
export function usesJobListTiming(
  staff?: { name?: string | null; employeeCode?: string | null } | null,
  user?: { username?: string | null; name?: string | null } | null,
): boolean {
  const code = staff?.employeeCode?.trim().toUpperCase() ?? "";
  if (code === "SJS-002") return true;
  const names = [staff?.name, user?.name]
    .map((value) => norm(value ?? ""))
    .filter(Boolean);
  if (names.some((name) => name.includes("afriyani") && name.includes("gunarti"))) {
    return true;
  }
  return (user?.username ?? "").trim().toLowerCase() === "apri";
}

export function parseClockTime(raw: string | null | undefined): string {
  const text = String(raw ?? "").trim();
  if (!text) return "";
  const iso = text.match(/^(\d{1,2}):(\d{2})(?::\d{2})?$/);
  if (iso) {
    const hour = Number(iso[1]);
    const minute = Number(iso[2]);
    if (hour > 23 || minute > 59) return "";
    return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
  }
  const dotted = text.match(/(\d{1,2})[.:](\d{2})/);
  if (!dotted) return "";
  const hour = Number(dotted[1]);
  const minute = Number(dotted[2]);
  if (hour > 23 || minute > 59) return "";
  return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}

export function parseTimeRange(raw: string): { startTime: string; endTime: string } {
  const text = raw.trim();
  if (!text) return { startTime: "", endTime: "" };
  const parts = text.split(/\s*[–—−-]\s*/);
  return {
    startTime: parseClockTime(parts[0] ?? ""),
    endTime: parseClockTime(parts[1] ?? ""),
  };
}

export function formatClockLabel(value: string | null | undefined): string {
  const time = parseClockTime(value ?? "");
  return time ? time.replace(":", ".") : "";
}

export function formatTimeRange(
  startTime: string | null | undefined,
  endTime: string | null | undefined,
): string {
  const start = formatClockLabel(startTime);
  const end = formatClockLabel(endTime);
  if (start && end) return `${start} – ${end}`;
  return start || end;
}

export function normalizePriority(raw: string): string {
  const text = norm(raw);
  if (!text) return "";
  if (text.startsWith("tinggi") || text === "high") return "Tinggi";
  if (text.startsWith("sedang") || text === "medium" || text === "sedang") {
    return "Sedang";
  }
  if (text.startsWith("rendah") || text === "low") return "Rendah";
  return raw.trim();
}

export function parseJobListDate(raw: string): string | null {
  const text = raw.trim().replace(/^:\s*/, "");
  if (!text) return null;
  const iso = text.match(/(\d{4})-(\d{2})-(\d{2})/);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  const dmy = text.match(/(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{2,4})/);
  if (dmy) {
    const day = Number(dmy[1]);
    const month = Number(dmy[2]);
    const year = Number(dmy[3].length === 2 ? `20${dmy[3]}` : dmy[3]);
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    }
  }
  const named = text.match(/(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})/);
  if (!named) return null;
  const month = MONTHS_ID[named[2].toLowerCase()];
  if (!month) return null;
  const day = Number(named[1]);
  if (day < 1 || day > 31) return null;
  return `${named[3]}-${month}-${String(day).padStart(2, "0")}`;
}

export function formatJobListDate(isoDate: string): string {
  const match = isoDate.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return isoDate;
  const date = new Date(`${isoDate}T00:00:00`);
  if (Number.isNaN(date.getTime())) return isoDate;
  return date.toLocaleDateString("id-ID", {
    day: "numeric",
    month: "long",
    year: "numeric",
  });
}

export function jobListStatusLabel(status: string): string {
  if (status === "done") return "Done";
  if (status === "in_progress" || status === "active") return "On Progress";
  if (status === "planned") return "Direncanakan";
  if (status === "on_hold") return "Ditunda";
  if (status === "cancelled") return "Batal";
  return status;
}

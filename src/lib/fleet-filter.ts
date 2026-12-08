export type FleetReport = {
  id: string;
  notedAt: string;
  reportDate: string;
  reportTime: string;
  plate: string;
  driver: string;
  vehicleType: string;
  km: string;
  issue: string;
  issueDone: string[];
  schedule: string;
  note: string;
  fullText: string;
  source: string;
  edited: boolean;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
};

export type FleetSnapshot = {
  rows: FleetReport[];
  total: number;
  hariIni: number;
  kendaraan: number;
  kendalaHariIni: number;
};

export type FleetFilter = {
  dari?: string;
  sampai?: string;
  nopol?: string;
  sopir?: string;
  urut?: string;
  /** penuh = semua kendala. sisa = yang belum dicentang saja. */
  isi?: "penuh" | "sisa";
};

export function filterFleetReports(
  rows: FleetReport[],
  filter: FleetFilter = {},
): FleetReport[] {
  const dari = filter.dari || "";
  const sampai = filter.sampai || "";
  const nopol = (filter.nopol || "").trim();
  const sopir = (filter.sopir || "").trim().toLowerCase();
  const filtered = rows.filter((row) => {
    const day = dateKey(row.reportDate) || dateKey(row.notedAt);
    if (dari && day && day < dari) return false;
    if (sampai && day && day > sampai) return false;
    if (nopol && row.plate !== nopol) return false;
    if (sopir && row.driver.trim().toLowerCase() !== sopir) return false;
    return true;
  });
  const urut = filter.urut || "tanggal-desc";
  filtered.sort((a, b) => {
    if (urut === "nopol-asc" || urut === "nopol-desc") {
      const diff = a.plate.localeCompare(b.plate, "id");
      return urut === "nopol-asc" ? diff : -diff;
    }
    if (urut === "sopir-asc" || urut === "sopir-desc") {
      const diff = a.driver.localeCompare(b.driver, "id");
      return urut === "sopir-asc" ? diff : -diff;
    }
    if (urut === "waktu-asc" || urut === "waktu-desc") {
      const diff = a.notedAt.localeCompare(b.notedAt);
      return urut === "waktu-asc" ? diff : -diff;
    }
    const diff = (dateKey(a.reportDate) || a.notedAt).localeCompare(
      dateKey(b.reportDate) || b.notedAt,
    );
    return urut === "tanggal-asc" ? diff : -diff;
  });
  return filtered;
}

export function issueItems(issue: string): Array<{ key: string; text: string }> {
  const count = new Map<string, number>();
  return issue
    .split(/\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((text) => {
      const body = text.replace(/^\d+(?:\.\d+)*[.)]\s*/, "").trim().toLowerCase();
      const next = (count.get(body) ?? 0) + 1;
      count.set(body, next);
      return { key: `${next}:${body}`, text };
    });
}

export function openIssueCount(issue: string, done: string[]): number {
  const handled = new Set(done);
  return issueItems(issue).filter((item) => !handled.has(item.key)).length;
}

/** Kendala yang belum dicentang, dinomori ulang. */
export function openIssues(issue: string, done: string[]): string {
  const handled = new Set(done);
  return issueItems(issue)
    .filter((item) => !handled.has(item.key))
    .map((item, index) => {
      const body = item.text.replace(/^\d+(?:\.\d+)*[.)]\s*/, "").trim();
      return `${index + 1}. ${body}`;
    })
    .join("\n");
}

/** `sisa` hanya menyisakan laporan yang masih punya kendala belum dicentang. */
export function rowsForExport(
  rows: FleetReport[],
  scope: "penuh" | "sisa",
): FleetReport[] {
  if (scope !== "sisa") return rows;
  return rows
    .map((row) => ({
      ...row,
      issue: openIssues(row.issue, row.issueDone),
      issueDone: [],
    }))
    .filter((row) => row.issue.trim());
}

export function issueWithStatus(issue: string, done: string[]): string {
  const handled = new Set(done);
  return issueItems(issue)
    .map((item) => (handled.has(item.key) ? `✓ ${item.text}` : item.text))
    .join("\n");
}

export function dateKey(value: string): string {
  const iso = /(\d{4})-(\d{2})-(\d{2})/.exec(value);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  const local = /(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{2,4})/.exec(value);
  if (local) {
    const year = local[3].length === 2 ? `20${local[3]}` : local[3];
    return `${year}-${local[2].padStart(2, "0")}-${local[1].padStart(2, "0")}`;
  }
  const months: Record<string, string> = {
    januari: "01",
    jan: "01",
    februari: "02",
    feb: "02",
    maret: "03",
    mar: "03",
    april: "04",
    apr: "04",
    mei: "05",
    juni: "06",
    jun: "06",
    juli: "07",
    jul: "07",
    agustus: "08",
    agu: "08",
    september: "09",
    sep: "09",
    oktober: "10",
    okt: "10",
    november: "11",
    nov: "11",
    desember: "12",
    des: "12",
  };
  const named =
    /(\d{1,2})\s+(januari|februari|maret|april|mei|juni|juli|agustus|september|oktober|november|desember|jan|feb|mar|apr|jun|jul|agu|sep|okt|nov|des)\b(?:\s+(\d{2,4}))?/i.exec(
      value,
    );
  if (!named) return "";
  const month = months[named[2].toLowerCase()];
  if (!month) return "";
  const year = named[3]
    ? named[3].length === 2
      ? `20${named[3]}`
      : named[3]
    : String(new Date().getFullYear());
  return `${year}-${month}-${named[1].padStart(2, "0")}`;
}

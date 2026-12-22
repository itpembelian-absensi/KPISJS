import * as XLSX from "xlsx";
import {
  formatJobListDate,
  formatTimeRange,
  jobListStatusLabel,
  normalizePriority,
  parseJobListDate,
  parseTimeRange,
} from "./staff-timing";
import type { KpiActivity, KpiProject, StaffMember } from "./types";

export type JobListKind = "kegiatan" | "project";

export type JobListRow = {
  no: string;
  startTime: string;
  endTime: string;
  title: string;
  unit: string;
  priority: string;
  statusRaw: string;
  notes: string;
  date: string | null;
  personName: string;
};

const MAX_ROWS = 400;

function cell(value: unknown): string {
  return String(value ?? "").replace(/\u00a0/g, " ").trim();
}

function norm(value: string): string {
  return value
    .toLowerCase()
    .replace(/[.*:+/\\-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function sheetRows(sheet: XLSX.WorkSheet): string[][] {
  return XLSX.utils.sheet_to_json(sheet, {
    header: 1,
    raw: false,
    defval: "",
    blankrows: false,
  }) as string[][];
}

function headerIndex(headers: string[], test: (value: string) => boolean): number {
  return headers.findIndex((header) => test(norm(header)));
}

export function isJobListGrid(rows: string[][]): boolean {
  return rows.some((row) => {
    const headers = row.map(cell);
    const hasTime = headers.some((header) => norm(header) === "waktu" || norm(header) === "jam");
    const hasTitle = headers.some((header) => {
      const key = norm(header);
      return (
        key.includes("aktivitas") ||
        key.includes("tugas") ||
        key === "judul" ||
        key.includes("rencana kerja")
      );
    });
    return hasTime && hasTitle;
  });
}

export function isJobListWorkbook(workbook: XLSX.WorkBook): boolean {
  return workbook.SheetNames.some((name) =>
    isJobListGrid(sheetRows(workbook.Sheets[name])),
  );
}

function isFooter(text: string): boolean {
  const key = norm(text);
  return (
    key.startsWith("demikian") ||
    key.startsWith("terimakasih") ||
    key.startsWith("terima kasih")
  );
}

function isNoiseTitle(title: string): boolean {
  const key = norm(title);
  return (
    !key ||
    key === "aktivitas tugas" ||
    key === "aktivitas" ||
    key.startsWith("demikian") ||
    key.startsWith("terima")
  );
}

export function parseJobListGrid(rows: string[][]): {
  rows: JobListRow[];
  date: string | null;
  personName: string;
} {
  let date: string | null = null;
  let personName = "";
  let columns: {
    no: number;
    time: number;
    title: number;
    unit: number;
    priority: number;
    status: number;
    notes: number;
  } | null = null;
  const parsed: JobListRow[] = [];

  for (const raw of rows) {
    const cells = raw.map(cell);
    const filled = cells.filter(Boolean);
    if (filled.length === 0) continue;
    const joined = filled.join(" ");
    if (!date) {
      const found = parseJobListDate(joined);
      if (found && /date|tanggal|job list|tgl/i.test(joined)) date = found;
    }
    if (isFooter(joined) || (filled.length === 1 && /^[A-Za-z .]+$/.test(filled[0]) && filled[0].split(" ").length <= 3 && parsed.length > 0 && !columns)) {
      if (filled.length === 1 && !isFooter(filled[0]) && !parseJobListDate(filled[0])) {
        personName = filled[0];
      }
      continue;
    }

    const timeIdx = headerIndex(cells, (value) => value === "waktu" || value === "jam");
    const titleIdx = headerIndex(
      cells,
      (value) =>
        value.includes("aktivitas") ||
        value.includes("tugas") ||
        value === "judul" ||
        value.includes("rencana kerja"),
    );
    if (timeIdx >= 0 && titleIdx >= 0) {
      columns = {
        no: headerIndex(cells, (value) => value === "no"),
        time: timeIdx,
        title: titleIdx,
        unit: headerIndex(cells, (value) => value === "unit" || value.includes("company") || value.includes("perusahaan")),
        priority: headerIndex(cells, (value) => value.includes("prioritas")),
        status: headerIndex(cells, (value) => value.startsWith("status")),
        notes: headerIndex(
          cells,
          (value) =>
            value.includes("catatan") ||
            value.includes("next") ||
            value.includes("keterangan") ||
            value === "deskripsi",
        ),
      };
      continue;
    }
    if (!columns) continue;
    const title = cells[columns.title] ?? "";
    if (isNoiseTitle(title)) continue;
    const range = parseTimeRange(cells[columns.time] ?? "");
    parsed.push({
      no: columns.no >= 0 ? cells[columns.no] ?? "" : "",
      startTime: range.startTime,
      endTime: range.endTime,
      title,
      unit: columns.unit >= 0 ? cells[columns.unit] ?? "" : "",
      priority: columns.priority >= 0 ? normalizePriority(cells[columns.priority] ?? "") : "",
      statusRaw: columns.status >= 0 ? cells[columns.status] ?? "" : "",
      notes: columns.notes >= 0 ? cells[columns.notes] ?? "" : "",
      date,
      personName,
    });
    if (parsed.length >= MAX_ROWS) break;
  }

  if (!personName) {
    for (let i = rows.length - 1; i >= 0; i -= 1) {
      const filled = rows[i].map(cell).filter(Boolean);
      if (filled.length !== 1) continue;
      if (isFooter(filled[0]) || parseJobListDate(filled[0])) continue;
      if (norm(filled[0]).includes("activity daily") || norm(filled[0]).includes("rencana")) {
        continue;
      }
      personName = filled[0];
      break;
    }
  }

  return {
    rows: parsed.map((row) => ({ ...row, date: row.date ?? date, personName: row.personName || personName })),
    date,
    personName,
  };
}

export function parseJobListWorkbook(buffer: Buffer): {
  rows: JobListRow[];
  date: string | null;
  personName: string;
  error?: string;
} {
  let workbook: XLSX.WorkBook;
  try {
    workbook = XLSX.read(buffer, { type: "buffer", cellDates: false });
  } catch {
    return {
      rows: [],
      date: null,
      personName: "",
      error: "File Excel tidak bisa dibaca. Simpan sebagai .xlsx lalu unggah lagi.",
    };
  }
  if (!isJobListWorkbook(workbook)) {
    return { rows: [], date: null, personName: "", error: "File ini bukan template job list berwaktu." };
  }
  const rows: JobListRow[] = [];
  let date: string | null = null;
  let personName = "";
  for (const name of workbook.SheetNames) {
    if (norm(name).includes("petunjuk")) continue;
    const parsed = parseJobListGrid(sheetRows(workbook.Sheets[name]));
    rows.push(...parsed.rows);
    date = date ?? parsed.date;
    personName = personName || parsed.personName;
  }
  return { rows, date, personName };
}

function blankRows(count: number): string[][] {
  return Array.from({ length: count }, (_, index) => [
    String(index + 1),
    "",
    "",
    "",
    "",
    "",
    "",
  ]);
}

export function buildJobListTemplate(input: {
  kind: JobListKind;
  departmentName: string;
  personName: string;
}): Buffer {
  const title =
    input.kind === "project"
      ? `Rencana Kerja Divisi ${input.departmentName}`
      : `Activity Daily Divisi ${input.departmentName}`;
  const rows: string[][] = [
    [title],
    ["Date", ""],
    [],
    ["No", "Waktu", "Aktivitas / Tugas", "Unit", "Prioritas", "Status", "Catatan / Next Step"],
    ...blankRows(10),
    [],
    ["", "Demikian Job List per Tgl"],
    ["", "Terimakasih,"],
    ["", input.personName || ""],
  ];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), "Job List");
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.aoa_to_sheet([
      ["Isi kolom Waktu seperti 09.00 – 09.30."],
      ["Prioritas: Rendah, Sedang, atau Tinggi."],
      ["Status: Done, On Progress, Direncanakan, atau Batal."],
      ["Tanggal diisi di baris Date, contoh 19 Desember 2026."],
      ["Baris tanpa aktivitas diabaikan. Unggah ulang file yang sama tidak membuat data dobel."],
    ]),
    "Petunjuk",
  );
  return XLSX.write(wb, { type: "buffer", bookType: "xlsx" }) as Buffer;
}

function reportRows(
  title: string,
  dateLabel: string,
  personName: string,
  items: Array<{
    startTime: string;
    endTime: string;
    title: string;
    unit: string;
    priority: string;
    status: string;
    notes: string;
  }>,
): string[][] {
  const header = [
    "No",
    "Waktu",
    "Aktivitas / Tugas",
    "Unit",
    "Prioritas",
    "Status",
    "Catatan / Next Step",
  ];
  const sections = [
    {
      label: "Berjalan",
      rows: items.filter(
        (item) => item.status !== "done" && item.status !== "cancelled",
      ),
    },
    {
      label: "Selesai",
      rows: items.filter((item) => item.status === "done"),
    },
    {
      label: "Batal",
      rows: items.filter((item) => item.status === "cancelled"),
    },
  ].filter((section) => section.rows.length > 0);

  const body: string[][] = [];
  if (sections.length === 0) {
    body.push(header, ["", "", "(belum ada data)", "", "", "", ""]);
  } else {
    for (const section of sections) {
      body.push([section.label], header);
      for (let index = 0; index < section.rows.length; index += 1) {
        const item = section.rows[index];
        body.push([
          String(index + 1),
          formatTimeRange(item.startTime, item.endTime),
          item.title,
          item.unit,
          item.priority,
          jobListStatusLabel(item.status),
          item.notes,
        ]);
      }
      body.push([]);
    }
  }

  return [
    [title],
    ["Date", `: ${dateLabel}`],
    [],
    ...body,
    ["", `Demikian Job List per Tgl ${dateLabel}`],
    ["", "Terimakasih,"],
    ["", personName],
  ];
}

function uniqueSheet(used: Set<string>, raw: string): string {
  const base = raw.replace(/[\\/?*[\]]/g, " ").trim().slice(0, 31) || "Sheet";
  let name = base;
  let i = 2;
  while (used.has(name)) {
    const suffix = ` (${i})`;
    name = `${base.slice(0, Math.max(1, 31 - suffix.length))}${suffix}`;
    i += 1;
  }
  used.add(name);
  return name;
}

export function buildActivityJobListReport(input: {
  activities: KpiActivity[];
  staff: StaffMember[];
  departmentName: string;
  personName: string;
}): Buffer {
  const wb = XLSX.utils.book_new();
  const used = new Set<string>();
  const byDate = new Map<string, KpiActivity[]>();
  for (const activity of input.activities) {
    const date = activity.activityDate || activity.createdAt.slice(0, 10);
    const list = byDate.get(date) ?? [];
    list.push(activity);
    byDate.set(date, list);
  }
  const dates = Array.from(byDate.keys()).sort();
  if (dates.length === 0) {
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.aoa_to_sheet(
        reportRows(
          `Activity Daily Divisi ${input.departmentName}`,
          "",
          input.personName,
          [],
        ),
      ),
      "Job List",
    );
  }
  for (const date of dates) {
    const items = (byDate.get(date) ?? []).slice().sort((a, b) =>
      (a.startTime || "").localeCompare(b.startTime || ""),
    );
    const owner =
      items
        .map((item) => input.staff.find((member) => member.id === item.assigneeStaffId)?.name)
        .find(Boolean) || input.personName;
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.aoa_to_sheet(
        reportRows(
          `Activity Daily Divisi ${input.departmentName}`,
          formatJobListDate(date),
          owner,
          items.map((item) => ({
            startTime: item.startTime,
            endTime: item.endTime,
            title: item.title,
            unit: item.unit,
            priority: item.priority,
            status: item.status,
            notes: item.description,
          })),
        ),
      ),
      uniqueSheet(used, date),
    );
  }
  return XLSX.write(wb, { type: "buffer", bookType: "xlsx" }) as Buffer;
}

export function buildProjectJobListReport(input: {
  projects: KpiProject[];
  staff: StaffMember[];
  departmentName: string;
  personName: string;
}): Buffer {
  const wb = XLSX.utils.book_new();
  const used = new Set<string>();
  const byDate = new Map<string, KpiProject[]>();
  for (const project of input.projects) {
    const date = project.startDate || project.createdAt.slice(0, 10);
    const list = byDate.get(date) ?? [];
    list.push(project);
    byDate.set(date, list);
  }
  const dates = Array.from(byDate.keys()).sort();
  if (dates.length === 0) {
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.aoa_to_sheet(
        reportRows(
          `Rencana Kerja Divisi ${input.departmentName}`,
          "",
          input.personName,
          [],
        ),
      ),
      "Job List",
    );
  }
  for (const date of dates) {
    const items = (byDate.get(date) ?? []).slice().sort((a, b) =>
      (a.startTime || "").localeCompare(b.startTime || ""),
    );
    const owner =
      items
        .map((item) => input.staff.find((member) => member.id === item.ownerStaffId)?.name)
        .find(Boolean) || input.personName;
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.aoa_to_sheet(
        reportRows(
          `Rencana Kerja Divisi ${input.departmentName}`,
          formatJobListDate(date),
          owner,
          items.map((item) => ({
            startTime: item.startTime,
            endTime: item.endTime,
            title: item.title,
            unit: item.unit,
            priority: item.priority,
            status: item.status,
            notes: item.description,
          })),
        ),
      ),
      uniqueSheet(used, date),
    );
  }
  return XLSX.write(wb, { type: "buffer", bookType: "xlsx" }) as Buffer;
}

export function mapJobListActivityStatus(raw: string): KpiActivity["status"] {
  const key = norm(raw);
  if (!key) return "in_progress";
  if (/done|selesai/.test(key)) return "done";
  if (/batal|cancel/.test(key)) return "cancelled";
  if (/rencana|plan/.test(key)) return "planned";
  return "in_progress";
}

export function mapJobListProjectStatus(raw: string): KpiProject["status"] {
  const key = norm(raw);
  if (!key) return "active";
  if (/done|selesai/.test(key)) return "done";
  if (/batal|cancel/.test(key)) return "cancelled";
  if (/tunda|hold/.test(key)) return "on_hold";
  if (/rencana|plan/.test(key)) return "planned";
  return "active";
}

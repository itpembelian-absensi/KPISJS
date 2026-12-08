import { randomUUID } from "crypto";
import fs from "fs";
import path from "path";
import ExcelJS from "exceljs";
import * as XLSX from "xlsx";
import { getDb } from "./db";
import {
  issueItems,
  openIssueCount,
  issueWithStatus,
  type FleetReport,
  type FleetSnapshot,
} from "./fleet-filter";

export type { FleetFilter, FleetReport, FleetSnapshot } from "./fleet-filter";

type FleetRow = {
  id: string;
  noted_at: string;
  report_date: string;
  report_time: string;
  plate: string;
  driver: string;
  vehicle_type: string;
  km: string;
  issue: string;
  issue_done_json: string;
  schedule: string;
  note: string;
  full_text: string;
  source: string;
  edited: number;
  created_by: string;
  created_at: string;
  updated_at: string;
};

const INLINE_LABELS: Array<[string, RegExp]> = [
  ["tanggal", /(?:tgl|tanggal|tol|tgi|tg1|tql)\s*[:\-•.]+/gi],
  ["hari", /hari\s*[:\-•.]+/gi],
  ["nopol", /(?:no\.?\s*po(?:lisi|[a-z]{1,2})|nopol)\b\s*[:\-•.]*/gi],
  ["sopir", /(?:(?:^|\n)\s*(?:so?pir|supir)(?:\s*[:\-•.]+\s*|\s+)|(?:so?pir|supir)\s*[:\-•.]+\s*)/gi],
  ["tipe", /tipe(?:\s+kendaraan)?\s*[:\-•.]*/gi],
  ["kendala", /kendala\s*[:\-•.]*/gi],
  ["jadwal", /(?:besok\s+ada\s+)?jadwal\s+kirim(?:\s+ke)?\s*[:\-•.]*/gi],
];

const FIELD: Record<string, RegExp> = {
  tanggal: /^(?:tgl|tanggal|tol|tgi|tg1|tql)[ \t]*[:\-]?[ \t]*(.+)$/im,
  nopol: /^(?:no\.?[ \t]*po(?:lisi|[a-z]{1,2})|nopol)\b[ \t]*[:\-•.]?[ \t]*(.+)$/im,
  sopir: /^(?:so?pir|supir)[ \t]*[:\-•.]?[ \t]*(.+)$/im,
  tipe: /^tipe(?:[ \t]+kendaraan)?[ \t]*[:\-]?[ \t]*(.+)$/im,
};

const PLATE_LINE = /^(?:[a-z]{1,2}\s*)?\d{3,4}\s*[a-z]{1,3}$/i;
const CLOCK_ONLY = /^(?:[01]?\d|2[0-3])[.:][0-5]\d$/;

function cleanText(value: unknown): string {
  if (value == null) return "";
  const text = String(value).replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  return text.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "").trim();
}

function stamp(date = new Date()): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())} ${p(date.getHours())}:${p(date.getMinutes())}`;
}

function todayKey(date = new Date()): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}`;
}

export function looksLikeReport(text: string): boolean {
  if (/\b(tgl|tanggal|no\.?\s*pol|nopol|sopir|kendala|jadwal)\b/i.test(text || "")) {
    return true;
  }
  return (text.match(/\n/g) || []).length >= 3 && text.trim().length > 80;
}

function splitReports(text: string): string[] {
  const marks = [...text.matchAll(/(?:^|\s)(?:tgl|tanggal)\s*[:\-•.]/gi)];
  if (marks.length > 1) {
    const chunks: string[] = [];
    marks.forEach((mark, index) => {
      const start = index === 0 ? 0 : mark.index ?? 0;
      const end =
        index + 1 < marks.length ? (marks[index + 1].index ?? text.length) : text.length;
      const chunk = text.slice(start, end).trim();
      if (chunk) chunks.push(chunk);
    });
    return chunks;
  }
  return text.trim() ? [text.trim()] : [];
}

function shortValue(value: string): string {
  if (!value) return "";
  return cleanText(value.split(/\n/)[0]);
}

function field(text: string, name: string): string {
  const match = FIELD[name].exec(text);
  const value = match ? cleanText(match[1]) : "";
  if (!value || /^[:\-•.\s]+$/.test(value)) return "";
  return value;
}

function plate(text: string): string {
  for (const line of text.split(/\n/)) {
    if (PLATE_LINE.test(line.trim())) return cleanText(line);
  }
  const match = /\b([A-Z]{1,2}\s*\d{3,4}\s*[A-Z]{1,3})\b/i.exec(text);
  return match ? cleanText(match[1]) : "";
}

function normalizePlate(value: string): string {
  value = shortValue(value);
  if (!value) return "";
  const match = /(?:^|[^A-Za-z0-9])([A-Za-z]{1,2}\s*)?(\d{3,4})(?:\s*([A-Za-z]{1,3})\b)?/.exec(
    ` ${value}`,
  );
  if (!match) return value;
  return [match[1], match[2], match[3]]
    .filter(Boolean)
    .map((part) => part.trim())
    .join(" ");
}

const MONTH_NAME =
  "januari|februari|maret|april|mei|juni|juli|agustus|september|oktober|november|desember";

function looseDate(text: string): string {
  const lineRe = new RegExp(
    `^(?:\\d{1,2}[.)]\\s*)?(?:\\d{1,2}[/\\-.]\\d{1,2}(?:[/\\-.]\\d{2,4})?|(?:\\d{1,2}\\s+)?(?:${MONTH_NAME}))$`,
    "i",
  );
  for (const line of text.split(/\n/)) {
    const value = line.trim();
    if (lineRe.test(value)) return value.replace(/^\d{1,2}[.)]\s*/, "");
  }
  return "";
}

function dropHeaderLines(value: string): string {
  const header = new RegExp(
    `^(?:\\d{1,2}[.)]\\s*)?(?:tgl|tanggal|tol|tgi|tg1|tql|hari|hare|no\\.?\\s*po(?:lisi|[a-z]{1,2})|nopol|so?pir|supir|tipe(?:\\s+kendaraan)?)\\b|^(?:\\d{1,2}[.)]\\s*)?(?:\\d{1,2}\\s+)?(?:${MONTH_NAME})$`,
    "i",
  );
  return value
    .split(/\n/)
    .filter((line) => {
      const value = line.trim();
      if (!value || /^ter$/i.test(value)) return false;
      return !header.test(value);
    })
    .join("\n");
}

function vehicleType(value: string): string {
  value = shortValue(value);
  if (value.includes("/")) value = value.split("/")[0].trim();
  return value;
}

function kmOf(text: string): string {
  const numbers = text.match(/\b\d{5,7}\b/);
  return numbers ? numbers[0] : "";
}

function isClock(value: string): boolean {
  const line = cleanText(value);
  if (CLOCK_ONLY.test(line)) return true;
  if (/^(?:jam\s*)?(?:[01]?\d|2[0-3])\s*[.: ]\s*[0-9a-z|]{2}$/i.test(line)) return true;
  if (/^\d{4}$/.test(line)) {
    const hour = Number(line.slice(0, 2));
    return hour <= 23 && Number(line.slice(2)) <= 59;
  }
  return false;
}

function formatClock(hour: string | number, minute: string): string {
  return `${String(Number(hour)).padStart(2, "0")}.${minute}`;
}

function resolveMinute(token: string): string {
  const digitOptions: Record<string, string[]> = {
    "0": ["0"],
    "1": ["1"],
    "2": ["2"],
    "3": ["3"],
    "4": ["4"],
    "5": ["5"],
    "6": ["6"],
    "7": ["7"],
    "8": ["8"],
    "9": ["9"],
    o: ["0"],
    i: ["1"],
    l: ["1"],
    "|": ["1"],
    z: ["2"],
    s: ["5"],
    g: ["4", "6", "9"],
    q: ["9"],
    b: ["6", "8"],
    a: ["4"],
  };
  const chars = token.toLowerCase().split("");
  let candidates = [""];
  for (const char of chars) {
    const options = digitOptions[char];
    if (!options) return "";
    candidates = candidates.flatMap((prefix) => options.map((digit) => prefix + digit));
  }
  return candidates.find((value) => Number(value) <= 59) || "";
}

function clocksInLine(line: string): string[] {
  const found: string[] = [];
  for (const match of line.matchAll(/(?<!\d)([01]?\d|2[0-3])[.:]([0-5]\d)(?!\d)/g)) {
    found.push(formatClock(match[1], match[2]));
  }
  const spaced = /^(?:jam\s*)?([01]?\d|2[0-3])\s+([0-5]\d)$/i.exec(line);
  if (spaced) found.push(formatClock(spaced[1], spaced[2]));
  const glued = /^(\d{4})$/.exec(line);
  if (glued) {
    const hour = Number(glued[1].slice(0, 2));
    const minute = glued[1].slice(2);
    if (hour <= 23 && Number(minute) <= 59) found.push(formatClock(hour, minute));
  }
  const broken = /^(?:jam\s*)?([01]?\d|2[0-3])\s*[.: ]\s*([0-9a-z|]{2})$/i.exec(line);
  if (broken && Number(broken[1]) <= 23) {
    const minute = resolveMinute(broken[2]);
    if (minute) found.push(formatClock(broken[1], minute));
  }
  return found;
}

function reportClock(text: string): string {
  const found = text
    .split(/\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .flatMap(clocksInLine);
  return found.length ? found[found.length - 1] : "";
}

function stripClock(value: string, clock: string): string {
  if (!value || !clock) return value || "";
  const hour = String(Number(clock.slice(0, 2)));
  const minute = clock.slice(3);
  const cleaned = value.replace(
    new RegExp(`(?<!\\d)0?${hour}[.:]${minute}(?!\\d)`, "g"),
    " ",
  );
  return cleaned.replace(/[ \t]{2,}/g, " ").trim();
}

function section(text: string, startPattern: RegExp, endPattern: RegExp): string {
  const match = startPattern.exec(text);
  if (!match || match.index == null) return "";
  const rest = text.slice(match.index + match[0].length);
  const endMatch = endPattern.exec(rest);
  const chunk = endMatch && endMatch.index != null ? rest.slice(0, endMatch.index) : rest;
  return chunk
    .split(/\n/)
    .map((line) => cleanText(line))
    .filter((line) => line && line !== ":" && line !== "-")
    .join("\n");
}

function asList(value: string): string {
  if (!value) return "";
  let text = value.replace(/•/g, "\n");
  text = text.replace(/(\d{1,2})\s+\./g, "$1.");
  text = text.replace(/(?<=\d)(?=[A-Za-zÀ-ÿ])/g, " ");
  text = text.replace(
    /(?<=\S)\s+(?=\d{1,2}(?:[.)](?!\d)|\.\d(?!\d)|\s+[A-Za-zÀ-ÿ]))/g,
    "\n",
  );
  text = text.replace(/^(\d{1,2})(?![.\d])\s+/gm, "$1. ");
  text = text.replace(/^(\d{1,2}[.)])(?=[A-Za-zÀ-ÿ])/gm, "$1 ");
  const lines = text
    .split(/\n/)
    .map((line) => cleanText(line))
    .filter(Boolean);
  const intro: string[] = [];
  const items: string[] = [];
  for (const line of lines) {
    if (/^\d+(?:\.\d+)*[.)]?$/.test(line) || isClock(line)) continue;
    const match = /^(\d+(?:\.\d+)*)[.)]?\s+(.*)$/.exec(line);
    const body = match ? cleanText(match[2]) : "";
    if (match && body && !isClock(body)) {
      items.push(body);
      continue;
    }
    if (items.length) items.push(line);
    else intro.push(line);
  }
  const numbered = items.map((item, index) => `${index + 1}. ${item}`);
  return [...intro, ...numbered].join("\n");
}

function inlineFields(text: string): Record<string, string> {
  const found: Array<[number, number, string]> = [];
  for (const [key, pattern] of INLINE_LABELS) {
    pattern.lastIndex = 0;
    for (const match of text.matchAll(pattern)) {
      const start = match.index ?? 0;
      found.push([start, start + match[0].length, key]);
    }
  }
  found.sort((a, b) => a[0] - b[0]);
  const chosen: Array<[number, number, string]> = [];
  for (const item of found) {
    if (chosen.length && item[0] < chosen[chosen.length - 1][1]) continue;
    chosen.push(item);
  }
  const values: Record<string, string> = {};
  chosen.forEach((item, index) => {
    const stop = index + 1 < chosen.length ? chosen[index + 1][0] : text.length;
    const value = cleanText(text.slice(item[1], stop));
    const bannerName = item[2] === "sopir" && /^[&]|^(?:kenek|dan)\b/i.test(value);
    if (value && !bannerName && !(item[2] in values)) values[item[2]] = value;
  });
  return values;
}

function parseBlock(text: string, source: string, moment: string): FleetDraft {
  const found = inlineFields(text);
  const nopol = found.nopol || field(text, "nopol") || plate(text);
  const jam = reportClock(text);
  const kendala =
    found.kendala ||
    section(text, /kendala\s*[:\-•.]?/i, /besok|jadwal\s+kirim/i);
  const jadwal =
    found.jadwal ||
    section(text, /(?:besok\s+ada\s+)?jadwal\s+kirim\s*(?:ke)?\s*[:\-•.]?/i, /^tgl\b/im);
  const preamble = text.split(/\b(?:tgl|tanggal)\b/i)[0] || "";
  const catatanLines = preamble
    .split(/\n/)
    .map((line) => line.trim().replace(/^["']|["']$/g, ""))
    .filter((line) => /sigap|suplai|wajib laporan|hari kemarin/i.test(line));
  if (found.hari) catatanLines.push(`Hari: ${found.hari}`);
  return {
    notedAt: moment,
    reportDate: shortValue(found.tanggal || field(text, "tanggal") || looseDate(text)),
    reportTime: jam,
    plate: normalizePlate(nopol),
    driver: shortValue(found.sopir || field(text, "sopir")),
    vehicleType: vehicleType(found.tipe || field(text, "tipe")),
    km: kmOf(text),
    issue: asList(stripClock(dropHeaderLines(kendala), jam)),
    issueDone: [],
    schedule: asList(stripClock(dropHeaderLines(jadwal), jam)),
    note: [...new Set(catatanLines)].join("\n"),
    fullText: text.trim(),
    source,
  };
}

export type FleetDraft = Omit<
  FleetReport,
  "id" | "edited" | "createdBy" | "createdAt" | "updatedAt"
>;

function normalizeOcr(text: string): string {
  return text
    .replace(/^\s*ter\s*[:\-•.]/gim, "Tgl: ")
    .replace(/\b(?:tol|tgi|tg1|tql)\s*[:\-•.]/gi, "Tgl: ")
    .replace(/\bno\.?\s*po(?:lisi|[a-z]{1,2})\b/gi, "No Pol")
    .replace(/\bhare\b/gi, "Hari")
    .replace(/\bdesem\S*/gi, "desember");
}

export function reportHasContent(draft: FleetDraft): boolean {
  return [
    draft.reportDate,
    draft.reportTime,
    draft.plate,
    draft.driver,
    draft.vehicleType,
    draft.km,
    draft.issue,
    draft.schedule,
    draft.note,
  ].some((value) => value.trim());
}

export function parseReports(
  text: string,
  source: string,
  notedAt?: Date,
): FleetDraft[] {
  const cleaned = normalizeOcr(cleanText(text));
  if (!cleaned) return [];
  const moment = stamp(notedAt);
  return splitReports(cleaned)
    .filter((block) => block.trim())
    .map((block) => parseBlock(block, source, moment));
}

function mapRow(row: FleetRow): FleetReport {
  return {
    id: row.id,
    notedAt: row.noted_at,
    reportDate: row.report_date,
    reportTime: row.report_time,
    plate: row.plate,
    driver: row.driver,
    vehicleType: row.vehicle_type,
    km: row.km,
    issue: row.issue,
    issueDone: parseDone(row.issue_done_json),
    schedule: row.schedule,
    note: row.note,
    fullText: row.full_text,
    source: row.source,
    edited: Boolean(row.edited),
    createdBy: row.created_by,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function snapshot(rows: FleetReport[]): FleetSnapshot {
  const today = todayKey();
  const todayRows = rows.filter((row) => row.notedAt.startsWith(today));
  const vehicles = new Set(
    rows.map((row) => cleanText(row.plate).toLowerCase()).filter(Boolean),
  );
  return {
    rows,
    total: rows.length,
    hariIni: todayRows.length,
    kendaraan: vehicles.size,
    kendalaHariIni: todayRows.reduce(
      (sum, row) => sum + openIssueCount(row.issue, row.issueDone),
      0,
    ),
  };
}

function cellText(value: unknown): string {
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    const hasTime = value.getHours() || value.getMinutes();
    const p = (n: number) => String(n).padStart(2, "0");
    const day = `${value.getFullYear()}-${p(value.getMonth() + 1)}-${p(value.getDate())}`;
    return hasTime ? `${day} ${p(value.getHours())}:${p(value.getMinutes())}` : day;
  }
  return cleanText(value);
}

function importLegacyWorkbook() {
  const db = getDb();
  const count = db.prepare("SELECT COUNT(*) AS n FROM fleet_reports").get() as {
    n: number;
  };
  if (count.n > 0) return;
  const candidates = [
    path.join(process.cwd(), "data", "rekapan.xlsx"),
    path.resolve(process.cwd(), "..", "Adminaplicator", "hasil", "rekapan.xlsx"),
  ];
  const file = candidates.find((item) => fs.existsSync(item));
  if (!file) return;
  const workbook = XLSX.readFile(file, { cellDates: true });
  const sheet = workbook.Sheets.Rekapan || workbook.Sheets[workbook.SheetNames[0]];
  if (!sheet) return;
  const records = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, {
    defval: "",
    raw: true,
  });
  const insert = db.prepare(
    `INSERT INTO fleet_reports (
      id, noted_at, report_date, report_time, plate, driver, vehicle_type, km,
      issue, schedule, note, full_text, source, edited, created_by, created_at, updated_at
    ) VALUES (
      @id, @noted_at, @report_date, @report_time, @plate, @driver, @vehicle_type, @km,
      @issue, @schedule, @note, @full_text, @source, @edited, @created_by, @created_at, @updated_at
    )`,
  );
  const seen = new Set<string>();
  const now = stamp();
  const write = db.transaction((items: Record<string, unknown>[]) => {
    for (const item of items) {
      const fullText = cellText(item["Teks lengkap"]);
      if (fullText && seen.has(fullText)) continue;
      if (fullText) seen.add(fullText);
      const noted = cellText(item["Waktu dicatat"]) || now;
      const hasContent = [
        "Tanggal",
        "No Pol",
        "Sopir",
        "Kendala",
        "Jadwal kirim",
        "Teks lengkap",
      ].some((key) => cellText(item[key]));
      if (!hasContent) continue;
      insert.run({
        id: randomUUID(),
        noted_at: noted,
        report_date: cellText(item.Tanggal),
        report_time: cellText(item["Waktu laporan"] || item.Jam),
        plate: cellText(item["No Pol"]),
        driver: cellText(item.Sopir),
        vehicle_type: cellText(item["Tipe kendaraan"]),
        km: cellText(item.KM),
        issue: cellText(item.Kendala),
        schedule: cellText(item["Jadwal kirim"]),
        note: cellText(item.Catatan),
        full_text: fullText,
        source: cellText(item.Sumber) || "rekapan.xlsx",
        edited: /^ya$/i.test(cellText(item.Disunting)) ? 1 : 0,
        created_by: "",
        created_at: noted,
        updated_at: now,
      });
    }
  });
  write(records);
}

export function getFleetReport(id: string): FleetReport | null {
  importLegacyWorkbook();
  const row = getDb()
    .prepare("SELECT * FROM fleet_reports WHERE id = ?")
    .get(id) as FleetRow | undefined;
  return row ? mapRow(row) : null;
}

function fillBlankFields() {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT * FROM fleet_reports
       WHERE trim(full_text) != ''
         AND (trim(report_date) = '' OR trim(driver) = '' OR trim(plate) = '' OR trim(report_time) = '')`,
    )
    .all() as FleetRow[];
  const update = db.prepare(
    `UPDATE fleet_reports SET
      report_date = @report_date,
      report_time = @report_time,
      plate = @plate,
      driver = @driver,
      vehicle_type = @vehicle_type,
      km = @km,
      issue = @issue,
      schedule = @schedule,
      note = @note,
      updated_at = @updated_at
     WHERE id = @id`,
  );
  const write = db.transaction((items: FleetRow[]) => {
    for (const row of items) {
      const parsed = parseReports(row.full_text, row.source)[0];
      if (!parsed) continue;
      update.run({
        id: row.id,
        report_date: row.report_date || parsed.reportDate,
        report_time: row.report_time || parsed.reportTime,
        plate: row.plate || parsed.plate,
        driver: row.driver || parsed.driver,
        vehicle_type: row.vehicle_type || parsed.vehicleType,
        km: row.km || parsed.km,
        issue: row.issue || parsed.issue,
        schedule: row.schedule || parsed.schedule,
        note: row.note || parsed.note,
        updated_at: stamp(),
      });
    }
  });
  write(rows);
}

export function listFleetReports(): FleetSnapshot {
  importLegacyWorkbook();
  fillBlankFields();
  const rows = (
    getDb()
      .prepare("SELECT * FROM fleet_reports ORDER BY noted_at DESC, created_at DESC")
      .all() as FleetRow[]
  ).map(mapRow);
  return snapshot(rows);
}

export function addFleetReports(
  drafts: FleetDraft[],
  createdBy: string,
): { added: number; skipped: number } {
  const db = getDb();
  const existing = new Set(
    (
      db
        .prepare("SELECT full_text FROM fleet_reports WHERE trim(full_text) != ''")
        .all() as Array<{ full_text: string }>
    ).map((row) => cleanText(row.full_text)),
  );
  const insert = db.prepare(
    `INSERT INTO fleet_reports (
      id, noted_at, report_date, report_time, plate, driver, vehicle_type, km,
      issue, schedule, note, full_text, source, edited, created_by, created_at, updated_at
    ) VALUES (
      @id, @noted_at, @report_date, @report_time, @plate, @driver, @vehicle_type, @km,
      @issue, @schedule, @note, @full_text, @source, 0, @created_by, @created_at, @updated_at
    )`,
  );
  let added = 0;
  let skipped = 0;
  const now = stamp();
  const write = db.transaction((items: FleetDraft[]) => {
    for (const item of items) {
      const key = cleanText(item.fullText);
      if (key && existing.has(key)) {
        skipped += 1;
        continue;
      }
      insert.run({
        id: randomUUID(),
        noted_at: item.notedAt || now,
        report_date: item.reportDate,
        report_time: item.reportTime,
        plate: item.plate,
        driver: item.driver,
        vehicle_type: item.vehicleType,
        km: item.km,
        issue: item.issue,
        schedule: item.schedule,
        note: item.note,
        full_text: item.fullText,
        source: item.source,
        created_by: createdBy,
        created_at: now,
        updated_at: now,
      });
      if (key) existing.add(key);
      added += 1;
    }
  });
  write(drafts);
  return { added, skipped };
}

export type FleetPatch = {
  reportDate?: string;
  reportTime?: string;
  plate?: string;
  driver?: string;
  vehicleType?: string;
  km?: string;
  issue?: string;
  schedule?: string;
  note?: string;
  issueDone?: string[];
};

export function updateFleetReport(id: string, fields: FleetPatch): FleetReport {
  const db = getDb();
  const current = db
    .prepare("SELECT * FROM fleet_reports WHERE id = ?")
    .get(id) as FleetRow | undefined;
  if (!current) throw new Error("Laporan tidak ditemukan.");
  const issue = cleanText(fields.issue ?? current.issue);
  const touchesContent = (
    [
      "reportDate",
      "reportTime",
      "plate",
      "driver",
      "vehicleType",
      "km",
      "issue",
      "schedule",
      "note",
    ] as const
  ).some((key) => fields[key] !== undefined);
  const next = {
    report_date: cleanText(fields.reportDate ?? current.report_date),
    report_time: cleanText(fields.reportTime ?? current.report_time),
    plate: normalizePlate(cleanText(fields.plate ?? current.plate)),
    driver: cleanText(fields.driver ?? current.driver),
    vehicle_type: cleanText(fields.vehicleType ?? current.vehicle_type),
    km: cleanText(fields.km ?? current.km),
    issue,
    issue_done_json: JSON.stringify(
      retainDone(issue, fields.issueDone ?? parseDone(current.issue_done_json)),
    ),
    schedule: cleanText(fields.schedule ?? current.schedule),
    note: cleanText(fields.note ?? current.note),
    edited: touchesContent ? 1 : current.edited,
    updated_at: stamp(),
  };
  db.prepare(
    `UPDATE fleet_reports SET
      report_date = @report_date,
      report_time = @report_time,
      plate = @plate,
      driver = @driver,
      vehicle_type = @vehicle_type,
      km = @km,
      issue = @issue,
      issue_done_json = @issue_done_json,
      schedule = @schedule,
      note = @note,
      edited = @edited,
      updated_at = @updated_at
     WHERE id = @id`,
  ).run({ ...next, id });
  return mapRow({ ...current, ...next });
}

function parseDone(value: string | null | undefined): string[] {
  try {
    const parsed = JSON.parse(value || "[]") as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.map((item) => String(item)).filter(Boolean);
  } catch {
    return [];
  }
}

function retainDone(issue: string, done: string[]): string[] {
  const keys = new Set(issueItems(issue).map((item) => item.key));
  return done.filter((key) => keys.has(key));
}

export function deleteFleetReport(id: string) {
  const result = getDb().prepare("DELETE FROM fleet_reports WHERE id = ?").run(id);
  if (!result.changes) throw new Error("Laporan tidak ditemukan.");
}

const EXPORT_COLUMNS: Array<{ header: string; key: keyof FleetReport | "editedLabel"; width: number }> = [
  { header: "Waktu dicatat", key: "notedAt", width: 19 },
  { header: "Tanggal", key: "reportDate", width: 16 },
  { header: "Waktu laporan", key: "reportTime", width: 14 },
  { header: "No Pol", key: "plate", width: 14 },
  { header: "Sopir", key: "driver", width: 16 },
  { header: "Tipe kendaraan", key: "vehicleType", width: 16 },
  { header: "KM", key: "km", width: 10 },
  { header: "Kendala", key: "issue", width: 36 },
  { header: "Jadwal kirim", key: "schedule", width: 32 },
  { header: "Catatan", key: "note", width: 28 },
  { header: "Teks lengkap", key: "fullText", width: 42 },
  { header: "Sumber", key: "source", width: 18 },
  { header: "Disunting", key: "editedLabel", width: 12 },
];

function exportValue(row: FleetReport, key: (typeof EXPORT_COLUMNS)[number]["key"]): string {
  if (key === "editedLabel" || key === "edited") return row.edited ? "ya" : "";
  if (key === "issue") return issueWithStatus(row.issue, row.issueDone);
  const value = row[key];
  return typeof value === "string" ? value : "";
}

function wrappedLines(value: string, width: number): number {
  if (!value) return 1;
  return value.split("\n").reduce((total, line) => {
    return total + Math.max(1, Math.ceil(line.length / Math.max(width, 8)));
  }, 0);
}

export async function fleetWorkbook(rows: FleetReport[]): Promise<Buffer> {
  const ordered = rows;
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "ITSUPPORT";
  const sheet = workbook.addWorksheet("Rekapan", {
    views: [{ state: "frozen", ySplit: 1, showGridLines: false }],
    pageSetup: {
      orientation: "landscape",
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
      paperSize: 9,
    },
  });
  sheet.columns = EXPORT_COLUMNS.map((column) => ({
    header: column.header,
    key: column.key,
    width: column.width,
  }));

  const thin = { style: "thin" as const, color: { argb: "FFD5DDD8" } };
  const border = { top: thin, left: thin, bottom: thin, right: thin };
  const header = sheet.getRow(1);
  header.height = 24;
  header.eachCell((cell) => {
    cell.font = { bold: true, color: { argb: "FFFFFFFF" }, name: "Calibri", size: 11 };
    cell.fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: "FF1F4E79" },
    };
    cell.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
    cell.border = border;
  });

  ordered.forEach((row, index) => {
    const values = EXPORT_COLUMNS.map((column) => exportValue(row, column.key));
    const added = sheet.addRow(values);
    const contentLines = Math.max(
      wrappedLines(row.issue, 36),
      wrappedLines(row.schedule, 32),
      wrappedLines(row.note, 28),
      1,
    );
    added.height = Math.min(78, Math.max(18, contentLines * 15));
    added.eachCell({ includeEmpty: true }, (cell, col) => {
      cell.alignment = { vertical: "top", wrapText: true };
      cell.border = border;
      cell.font = { name: "Calibri", size: 11 };
      if (index % 2 === 1 && col <= EXPORT_COLUMNS.length) {
        cell.fill = {
          type: "pattern",
          pattern: "solid",
          fgColor: { argb: "FFF7F9F8" },
        };
      }
    });
  });

  sheet.autoFilter = {
    from: "A1",
    to: `${columnLetter(EXPORT_COLUMNS.length)}${Math.max(ordered.length + 1, 1)}`,
  };

  const buffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(buffer);
}

function columnLetter(index: number): string {
  let value = index;
  let letters = "";
  while (value > 0) {
    const mod = (value - 1) % 26;
    letters = String.fromCharCode(65 + mod) + letters;
    value = Math.floor((value - 1) / 26);
  }
  return letters;
}


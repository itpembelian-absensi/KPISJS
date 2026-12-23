import JSZip from "jszip";
import * as XLSX from "xlsx";
import { getDb } from "./db";
import {
  listKpiActivities,
  listKpiProjects,
  upsertKpiActivity,
} from "./kpi-ops";
import {
  emptyDailyReport,
  reportTitle as reportTitleFor,
  SALES_REGIONS,
  summarizeDailyReport,
  WEEKDAYS,
} from "./daily-report";
import { findEntityByName } from "./entity-ops";
import {
  mapJobListActivityStatus,
  parseJobListWorkbook,
} from "./job-list";
import { usesJobListTiming } from "./staff-timing";
import { uniqueDepartmentScoreRules } from "./activity-score-metrics";
import { listKpiScoreIndicators } from "./kpi-score-ops";
import { assessmentFromPriority, assessmentFromProject } from "./work-kpi";
import { scoreRuleDisplayLabel } from "./work-report";
import { getDepartment, listKpiFunctions, listStaff } from "./store";
import {
  activityCompanyName,
  activityRemarkText,
  composeActivityDescription,
} from "./work-report";
import type {
  DailyReportDetail,
  DailyReportKind,
  Department,
  KpiActivity,
  KpiActivityFrequency,
  KpiActivityStatus,
  KpiFunction,
  KpiProject,
  KpiScoreIndicator,
  StaffMember,
} from "./types";

const MAX_BYTES = 5 * 1024 * 1024;
const MAX_ROWS = 400;

export type ActivityTemplateKind = "it" | "marketing" | "generic";

type Section = "daily" | "pending" | "visit" | "deal" | "plan" | "lead" | "skip";

type Col =
  | "no"
  | "title"
  | "company"
  | "collab"
  | "status"
  | "result"
  | "area"
  | "kind"
  | "visitNo"
  | "next"
  | "product"
  | "qty"
  | "amount"
  | "time"
  | "reason"
  | "source"
  | "pic"
  | "fn"
  | "project"
  | "scoreRule"
  | "date";

const FREQUENCIES: KpiActivityFrequency[] = ["daily", "weekly", "monthly"];

export function activityTemplateKind(dept: {
  code: string;
  name: string;
}): ActivityTemplateKind {
  const text = `${dept.code} ${dept.name}`.toLowerCase();
  if (
    /(^|[^a-z])it([^a-z]|$)/.test(text) ||
    text.includes("information technology") ||
    text.includes("teknologi informasi")
  ) {
    return "it";
  }
  if (/market|sales|penjualan|lapangan/.test(text)) return "marketing";
  return "generic";
}

function norm(value: string): string {
  return value
    .toLowerCase()
    .replace(/[.*:+/\\-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function parseDate(raw: string): string | null {
  const s = raw.trim().replace(/\s+/g, "");
  if (!s || /^_+$/.test(s) || s.includes("__")) return null;
  const iso = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  const dmy = s.match(/^(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{2,4})$/);
  if (!dmy) return null;
  let day = Number(dmy[1]);
  let month = Number(dmy[2]);
  let year = Number(dmy[3].length === 2 ? `20${dmy[3]}` : dmy[3]);
  if (month > 12 && day <= 12) {
    const swap = day;
    day = month;
    month = swap;
  }
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function columnKey(header: string): Col | null {
  const h = norm(header);
  if (!h) return null;
  if (h === "no") return "no";
  if (h.includes("area customer") || h.includes("nama customer") || h.includes("nama prospek")) {
    return "title";
  }
  if (h.includes("prioritas follow")) return "title";
  if (
    h === "activity" ||
    h === "activty" ||
    h === "aktivitas" ||
    h === "kegiatan" ||
    h.startsWith("judul")
  ) {
    return "title";
  }
  if (h.startsWith("area")) return "area";
  if (h.includes("company") || h.includes("perusahaan")) return "company";
  if (
    h.includes("kerjasama") ||
    h.includes("dept lain") ||
    h.includes("departemen lain")
  ) {
    return "collab";
  }
  if (h.startsWith("status")) return "status";
  if (
    h.includes("remark") ||
    h.includes("catatan") ||
    h.includes("keterangan") ||
    h === "detail" ||
    h.includes("hasil") ||
    h.includes("respon")
  ) {
    return "result";
  }
  if (h.includes("next action") || h.includes("rencana pendekatan") || h.startsWith("tujuan")) {
    return "next";
  }
  if (h === "jenis" || h === "channel" || h.startsWith("channel ")) return "kind";
  if (h.includes("kunjungan")) return "visitNo";
  if (h.includes("produk")) return "product";
  if (h === "qty" || h.startsWith("qty ")) return "qty";
  if (h.includes("omset")) return "amount";
  if (h === "jam") return "time";
  if (h.includes("alasan")) return "reason";
  if (h.startsWith("sumber")) return "source";
  if (h === "pic" || h.startsWith("pic ") || h.includes("penanggung")) return "pic";
  if (h.includes("aturan skor") || h.includes("skor kpi")) return "scoreRule";
  if (h.includes("fungsi")) return "fn";
  if (h.includes("project")) return "project";
  if (h === "tanggal" || h === "date") return "date";
  return null;
}

function sectionOf(text: string): Section | null {
  const s = norm(text);
  if (!s || s.length > 80) return null;
  if (s.includes("pekerjaan pending") || s === "pending") return "pending";
  if (s.includes("detail kunjungan") || s.includes("detail komunikasi")) return "visit";
  if (s.includes("deal") || s.includes("po yang didapat") || s.includes("laporan order")) {
    return "deal";
  }
  if (s.startsWith("prospek") || s.includes("prospek baru") || s.includes("prospek /")) {
    return "lead";
  }
  if (s.includes("rencana besok") || s.includes("follow up customer") || s.includes("prioritas besok")) {
    return "plan";
  }
  if (
    s.includes("ringkasan") ||
    s.includes("penilaian kpi") ||
    s.includes("panduan skor") ||
    s.includes("rincian target")
  ) {
    return "skip";
  }
  return null;
}

function sectionFromSheet(name: string): Section {
  const s = norm(name);
  if (s.includes("pending")) return "pending";
  if (s.includes("deal") || s.includes("order")) return "deal";
  if (s.includes("prospek") || s.includes("lead")) return "lead";
  if (s.includes("rencana") || s.includes("follow")) return "plan";
  if (s.includes("komunikasi") || s.includes("kunjungan") || s.includes("visit")) return "visit";
  return "daily";
}

function looksLikeStatus(value: string): boolean {
  const s = norm(value);
  return /^(done|selesai|pending|berjalan|batal|cancel|cancelled|win|lost|prospect|discovery|negotiation|nego|rencana|direncanakan|planned|in progress|on progress)$/.test(
    s,
  );
}

function mapStatus(raw: string, fallback: KpiActivityStatus): KpiActivityStatus {
  const s = norm(raw);
  if (!s || !looksLikeStatus(raw)) return fallback;
  if (/done|selesai|win|closing|closed/.test(s)) return "done";
  if (/batal|cancel|lost|gagal/.test(s)) return "cancelled";
  if (/rencana|plan/.test(s)) return "planned";
  return "in_progress";
}

function fallbackStatus(section: Section): KpiActivityStatus {
  if (section === "plan") return "planned";
  if (section === "deal") return "done";
  return "in_progress";
}

function isIgnoredSheet(name: string): boolean {
  const s = norm(name);
  return s.includes("petunjuk") || s.includes("panduan") || s.includes("daftar");
}

function isPlaceholder(value: string): boolean {
  const s = value.trim();
  if (!s) return true;
  if (/^[_\s.\-/]+$/.test(s)) return true;
  if (s.includes("__")) return true;
  return false;
}

function identityLabel(text: string): "person" | "date" | "area" | null {
  const s = norm(text);
  if (s.startsWith("nama sales") || s.startsWith("nama staff") || s === "nama") {
    return "person";
  }
  if (s === "tanggal" || s === "date") return "date";
  if (s.startsWith("area hari")) return "area";
  return null;
}

function isNoiseTitle(title: string): boolean {
  const s = norm(title);
  if (!s || /^\d+$/.test(s) || isPlaceholder(s)) return true;
  return (
    s.startsWith("total") ||
    s.startsWith("target omset") ||
    s.startsWith("kekurangan") ||
    s.startsWith("target harian") ||
    s === "activity" ||
    s === "nama customer"
  );
}

type Draft = {
  title: string;
  description: string;
  status: KpiActivityStatus;
  activityDate: string | null;
  assigneeName: string;
  functionName: string;
  projectName: string;
  scoreRuleName: string;
  collaboratorNames?: string;
  startTime?: string;
  endTime?: string;
  priority?: string;
  unit?: string;
  detail?: DailyReportDetail | null;
};

function pushLine(lines: string[], label: string, value: string) {
  const text = value.trim();
  if (!text) return;
  lines.push(label ? `${label}: ${text}` : text);
}

function cleanValue(value: string): string {
  const text = value.trim();
  return isPlaceholder(text) ? "" : text;
}

function isTemplateHint(value: string): boolean {
  const s = norm(value);
  if (!s) return true;
  if (s.includes("senin") && s.includes("sabtu")) return true;
  if (s.includes("jabodetabek") && s.includes("kalimantan") && s.includes("sulawesi")) {
    return true;
  }
  if (s.includes("whatsapp") && s.includes("telepon")) return true;
  return false;
}

function weekdayValue(value: string): string {
  if (isTemplateHint(value)) return "";
  const s = norm(value);
  return WEEKDAYS.find((day) => s === norm(day)) ?? "";
}

function regionValue(value: string): string {
  if (isTemplateHint(value)) return "";
  const s = norm(value);
  return SALES_REGIONS.find((item) => norm(item) === s) ?? "";
}

function kindFromHeading(text: string): DailyReportKind | null {
  const s = norm(text);
  if (!s.includes("form laporan") && !s.includes("laporan harian")) return null;
  if (s.includes("market") || s.includes("in house")) return "marketing";
  return "sales";
}

function blankReport(kind: DailyReportKind): DailyReportDetail {
  const detail = emptyDailyReport(kind);
  detail.visits = [];
  detail.contacts = [];
  detail.deals = [];
  detail.plans = [];
  detail.followUps = [];
  detail.prospects = [];
  return detail;
}

function finishReport(detail: DailyReportDetail): DailyReportDetail {
  const empty = emptyDailyReport(detail.kind);
  const visits = detail.visits.filter((item) => item.customer.trim());
  const contacts = detail.contacts.filter((item) => item.customer.trim());
  const deals = detail.deals.filter((item) => item.customer.trim() || item.product.trim());
  const plans = detail.plans.filter((item) => item.place.trim() || item.purpose.trim());
  const followUps = detail.followUps.filter((item) => item.priority.trim() || item.reason.trim());
  const prospects = detail.prospects.filter((item) => item.name.trim());
  return {
    ...detail,
    visits: visits.length ? visits : empty.visits,
    contacts: contacts.length ? contacts : empty.contacts,
    deals: deals.length ? deals : empty.deals,
    plans: plans.length ? plans : empty.plans,
    followUps: followUps.length ? followUps : empty.followUps,
    prospects: prospects.length ? prospects : empty.prospects,
  };
}

function readCol(
  cells: string[],
  columns: Partial<Record<Col, number>>,
  key: Col,
): string {
  const index = columns[key];
  if (index == null) return "";
  return cleanValue(cells[index] ?? "");
}

function applyReportHeader(detail: DailyReportDetail, cells: string[]) {
  for (let i = 0; i < cells.length; i += 1) {
    const label = norm(cells[i]);
    const value = cells[i + 1] ?? "";
    if (!label || !value) continue;
    if (label === "tanggal" || label === "date") {
      const date = parseDate(value);
      if (date) detail.tanggal = date;
    } else if (
      label.startsWith("nama sales") ||
      label.startsWith("nama staff") ||
      label === "nama"
    ) {
      const name = cleanValue(value);
      if (name && !parseDate(value)) detail.nama = name;
    } else if (label.startsWith("area hari")) {
      const area = cleanValue(value);
      if (area) detail.areaHariIni = area;
    } else if (label.startsWith("hari ke")) {
      const day = weekdayValue(value);
      if (day) detail.hariKe = day;
    } else if (label === "wilayah" || label.startsWith("wilayah penugasan")) {
      const region = regionValue(value);
      if (region) detail.wilayah = region;
    } else if (label === "kota") {
      const city = cleanValue(value);
      if (city) detail.kota = city;
    } else if (label.startsWith("channel utama")) {
      const channel = cleanValue(value);
      if (channel && !isTemplateHint(channel)) detail.channelUtama = channel;
    } else if (label === "hari") {
      const day = weekdayValue(value);
      if (day) detail.hari = day;
    }
  }
}

function applyReportMetric(
  detail: DailyReportDetail,
  cells: string[],
  slot: { current: "jabodetabek" | "luar" | null },
) {
  const metric = norm(cells[0] ?? "");
  if (!metric || metric === "metrik" || metric.length > 80) return;
  if (
    cells.length < 2 &&
    !metric.startsWith("nama customer baru") &&
    !metric.startsWith("nama lead")
  ) {
    return;
  }
  if (metric.startsWith("nama customer baru") || metric.startsWith("nama lead")) {
    const name = cells.slice(1).map(cleanValue).find(Boolean) ?? "";
    if (slot.current === "luar") detail.newLuarKotaName = name;
    else detail.newJabodetabekName = name;
    slot.current = null;
    return;
  }
  const aktual = cells.length >= 3 ? cleanValue(cells[2] ?? "") : "";
  if (detail.kind === "marketing") {
    if (metric.includes("kontak")) detail.contactAktual = aktual;
    else if (metric.includes("luar")) {
      detail.leadLuarKotaAktual = aktual;
      slot.current = "luar";
    } else if (metric.includes("jabodetabek") || metric.includes("lead")) {
      detail.leadJabodetabekAktual = aktual;
      slot.current = "jabodetabek";
    }
    return;
  }
  if (metric.includes("dikunjungi") || metric.includes("visit")) detail.visitAktual = aktual;
  else if (metric.includes("follow")) detail.followUpAktual = aktual;
  else if (metric.includes("quotation")) detail.quotationAktual = aktual;
  else if (metric.includes("luar kota")) {
    detail.newLuarKotaAktual = aktual;
    slot.current = "luar";
  } else if (metric.includes("jabodetabek")) {
    detail.newJabodetabekAktual = aktual;
    slot.current = "jabodetabek";
  }
}

function applyOmset(detail: DailyReportDetail, cells: string[]): boolean {
  const labels = cells.map((cell) => norm(cell));
  const index = labels.findIndex(
    (label) =>
      label.startsWith("total omset") ||
      label.startsWith("target omset") ||
      label.startsWith("kekurangan omset"),
  );
  if (index < 0) return false;
  const label = labels[index] ?? "";
  const amount = cells.slice(index + 1).map(cleanValue).filter(Boolean).at(-1) ?? "";
  if (label.startsWith("total omset")) detail.omsetTotal = amount;
  else if (label.startsWith("target omset")) detail.omsetTarget = amount;
  else if (label.includes("bulan")) detail.omsetKurangBulan = amount;
  else detail.omsetKurangHari = amount;
  return true;
}

function absorbReportRow(
  detail: DailyReportDetail,
  section: Section,
  columns: Partial<Record<Col, number>>,
  cells: string[],
) {
  if (columns.title == null) return;
  const customer = readCol(cells, columns, "title");
  if (section === "visit") {
    if (!customer) return;
    if (detail.kind === "marketing") {
      detail.contacts.push({
        customer,
        area: readCol(cells, columns, "area"),
        channel: readCol(cells, columns, "kind") || "WA/Tlp",
        status: readCol(cells, columns, "status"),
        result: readCol(cells, columns, "result"),
        next: readCol(cells, columns, "next"),
      });
      return;
    }
    detail.visits.push({
      customer,
      area: readCol(cells, columns, "area"),
      jenis: readCol(cells, columns, "kind") || "Visit",
      visitNo: readCol(cells, columns, "visitNo"),
      status: readCol(cells, columns, "status"),
      result: readCol(cells, columns, "result"),
      next: readCol(cells, columns, "next"),
    });
    return;
  }
  if (section === "deal") {
    const product = readCol(cells, columns, "product");
    if (!customer && !product) return;
    detail.deals.push({
      customer,
      area: readCol(cells, columns, "area"),
      product,
      qty: readCol(cells, columns, "qty"),
      omset: readCol(cells, columns, "amount"),
    });
    return;
  }
  if (section === "plan" && columns.reason != null && columns.time == null) {
    const reason = readCol(cells, columns, "reason");
    if (!customer && !reason) return;
    detail.followUps.push({ priority: customer, reason });
    return;
  }
  if (section === "plan") {
    const place = customer;
    const purpose = readCol(cells, columns, "next");
    if (!place && !purpose) return;
    detail.plans.push({
      time: readCol(cells, columns, "time"),
      place,
      purpose,
    });
    return;
  }
  if (section === "lead") {
    if (!customer) return;
    detail.prospects.push({
      name: customer,
      source: readCol(cells, columns, "source"),
      plan: readCol(cells, columns, "next"),
    });
  }
}

function titleFor(section: Section, name: string, kind: string): string {
  const clean = name.trim();
  if (section === "deal") return `Deal ${clean}`;
  if (section === "plan") return `Rencana ${clean}`;
  if (section === "lead") return `Lead baru ${clean}`;
  if (section === "visit") {
    const k = norm(kind);
    if (!k || k === "visit") return `Kunjungan ${clean}`;
    if (k.includes("wa") || k.includes("tlp") || k.includes("telepon")) {
      return `Kontak ${clean}`;
    }
    return `${kind.trim()} ${clean}`;
  }
  return clean;
}

export function parseActivityGrid(
  sheetName: string,
  rows: string[][],
): { drafts: Draft[]; warnings: string[] } {
  const drafts: Draft[] = [];
  const warnings: string[] = [];
  let section = sectionFromSheet(sheetName);
  let columns: Partial<Record<Col, number>> | null = null;
  let reportDate: string | null = null;
  let personName = "";
  let headerArea = "";
  let pendingLabel: "person" | "date" | "area" | null = null;
  let reportTitle: string | null = null;
  let reportDetail: DailyReportDetail | null = null;
  const nameSlot: { current: "jabodetabek" | "luar" | null } = { current: null };
  let captureMetrics = false;

  const cellsOf = (row: string[]) => row.map((cell) => String(cell ?? "").trim());

  function flushReport() {
    if (!reportTitle || !reportDetail) {
      reportTitle = null;
      reportDetail = null;
      return;
    }
    const detail = finishReport(reportDetail);
    drafts.push({
      title: reportTitle,
      description: summarizeDailyReport(detail),
      status: "in_progress",
      activityDate: detail.tanggal || null,
      assigneeName: detail.nama,
      functionName: "",
      projectName: "",
      scoreRuleName: "",
      detail,
    });
    reportTitle = null;
    reportDetail = null;
  }

  for (const raw of rows) {
    const cells = cellsOf(raw);
    const filled = cells.filter(Boolean);
    if (filled.length === 0) continue;
    const joined = filled.join(" ");
    const kind = filled.length <= 2 ? kindFromHeading(joined) : null;
    if (kind) {
      flushReport();
      reportTitle = reportTitleFor(kind);
      reportDetail = blankReport(kind);
      personName = "";
      headerArea = "";
      reportDate = null;
      section = "daily";
      columns = null;
      pendingLabel = null;
      nameSlot.current = null;
      captureMetrics = false;
      continue;
    }
    const banner = filled.length === 1 ? sectionOf(joined) : null;
    if (banner === "pending") {
      section = "pending";
      captureMetrics = false;
      continue;
    }
    if (banner) {
      section = banner;
      columns = null;
      pendingLabel = null;
      captureMetrics = banner === "skip" && norm(joined).includes("ringkasan");
      continue;
    }
    if (reportDetail && (section === "skip" || section === "daily")) {
      applyReportHeader(reportDetail, cells);
      if (captureMetrics) applyReportMetric(reportDetail, cells, nameSlot);
      if (reportDetail.nama) personName = reportDetail.nama;
      if (reportDetail.tanggal) reportDate = reportDetail.tanggal;
      if (reportDetail.areaHariIni) headerArea = reportDetail.areaHariIni;
      continue;
    }
    if (reportDetail && applyOmset(reportDetail, cells)) continue;
    if (section === "skip") continue;

    if (filled.length === 1) {
      const label = identityLabel(filled[0]);
      if (label) {
        pendingLabel = label;
        continue;
      }
      if (pendingLabel && !isPlaceholder(filled[0])) {
        if (pendingLabel === "date") reportDate = parseDate(filled[0]) ?? reportDate;
        else if (pendingLabel === "person") personName = filled[0];
        else headerArea = filled[0];
        pendingLabel = null;
        continue;
      }
    }

    const header: Partial<Record<Col, number>> = {};
    cells.forEach((cell, index) => {
      const key = columnKey(cell);
      if (key && header[key] == null) header[key] = index;
    });
    if (header.title != null && Object.keys(header).length >= 2) {
      columns = header;
      continue;
    }

    for (let i = 0; i < cells.length; i += 1) {
      const label = norm(cells[i]);
      const value = cells[i + 1] ?? "";
      if (!label || !value) continue;
      if (label === "tanggal" || label === "date") {
        reportDate = parseDate(value) ?? reportDate;
      } else if (
        label.startsWith("nama sales") ||
        label.startsWith("nama staff") ||
        label === "nama"
      ) {
        const name = cleanValue(value);
        if (name && !parseDate(value)) personName = name;
      } else if (label.startsWith("area hari")) {
        const area = cleanValue(value);
        if (area) headerArea = area;
      }
    }

    if (reportDetail) {
      if (columns) absorbReportRow(reportDetail, section, columns, cells);
      continue;
    }

    if (!columns || columns.title == null) continue;
    const titleCell = cells[columns.title] ?? "";
    if (isNoiseTitle(titleCell)) continue;

    const statusCell = columns.status != null ? cells[columns.status] ?? "" : "";
    const resultCell = columns.result != null ? cells[columns.result] ?? "" : "";
    let result = resultCell;
    if (statusCell && !looksLikeStatus(statusCell)) {
      result = [statusCell, result].filter(Boolean).join("\n");
    }
    const activityKind = columns.kind != null ? cells[columns.kind] ?? "" : "";
    const lines: string[] = [];
    pushLine(lines, "Perusahaan", columns.company != null ? cells[columns.company] ?? "" : "");
    pushLine(lines, "Area", columns.area != null ? cells[columns.area] ?? "" : headerArea);
    pushLine(lines, "Jenis", activityKind);
    pushLine(
      lines,
      "Kunjungan ke",
      columns.visitNo != null ? cells[columns.visitNo] ?? "" : "",
    );
    pushLine(lines, "Jam", columns.time != null ? cells[columns.time] ?? "" : "");
    pushLine(lines, "Produk", columns.product != null ? cells[columns.product] ?? "" : "");
    pushLine(lines, "Qty", columns.qty != null ? cells[columns.qty] ?? "" : "");
    pushLine(lines, "Omset", columns.amount != null ? cells[columns.amount] ?? "" : "");
    pushLine(lines, "Sumber", columns.source != null ? cells[columns.source] ?? "" : "");
    pushLine(lines, "Alasan", columns.reason != null ? cells[columns.reason] ?? "" : "");
    pushLine(lines, "", result);
    pushLine(lines, "Next action", columns.next != null ? cells[columns.next] ?? "" : "");

    const rowDate =
      columns.date != null ? parseDate(cells[columns.date] ?? "") : null;
    const rowNo = columns.no != null ? (cells[columns.no] ?? "").trim() : "";
    const baseTitle = titleFor(section, titleCell, activityKind);
    const numberedTitle = /^\d+$/.test(rowNo)
      ? `${rowNo}. ${baseTitle}`
      : baseTitle;
    const rowTitle =
      section === "pending" ? `Pending ${numberedTitle}` : numberedTitle;
    const description = lines.join("\n");
    drafts.push({
      title: rowTitle,
      description,
      status: mapStatus(statusCell, fallbackStatus(section)),
      activityDate: rowDate ?? reportDate,
      assigneeName:
        (columns.pic != null ? cells[columns.pic] ?? "" : "") || personName,
      functionName: columns.fn != null ? cells[columns.fn] ?? "" : "",
      projectName: columns.project != null ? cells[columns.project] ?? "" : "",
      scoreRuleName:
        columns.scoreRule != null ? cells[columns.scoreRule] ?? "" : "",
      collaboratorNames:
        columns.collab != null ? cells[columns.collab] ?? "" : "",
    });
    if (drafts.length > MAX_ROWS) {
      warnings.push(`Hanya ${MAX_ROWS} baris pertama yang dibaca.`);
      break;
    }
  }

  flushReport();
  return { drafts, warnings };
}

function decodeXml(text: string): string {
  return text
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'");
}

function tagBoundary(char: string | undefined): boolean {
  return (
    char === ">" ||
    char === " " ||
    char === "/" ||
    char === "\t" ||
    char === "\n" ||
    char === "\r"
  );
}

/** Cocokkan tag Word utuh. `<w:p` tidak boleh ikut menangkap `<w:pPr`. */
function indexOfTag(xml: string, tag: string, from: number, closing = false): number {
  const needle = closing ? `</${tag}` : `<${tag}`;
  let i = from;
  while (i < xml.length) {
    const found = xml.indexOf(needle, i);
    if (found < 0) return -1;
    if (tagBoundary(xml[found + needle.length])) return found;
    i = found + 1;
  }
  return -1;
}

function findTagEnd(xml: string, start: number, tag: string): number {
  const openEnd = xml.indexOf(">", start);
  if (openEnd < 0) return xml.length;
  if (xml[openEnd - 1] === "/") return openEnd + 1;

  let depth = 0;
  let i = start;
  while (i < xml.length) {
    const nextOpen = indexOfTag(xml, tag, i, false);
    const nextClose = indexOfTag(xml, tag, i, true);
    if (nextClose < 0) return xml.length;
    if (nextOpen >= 0 && nextOpen < nextClose) {
      depth += 1;
      i = nextOpen + tag.length + 1;
    } else {
      depth -= 1;
      const closeEnd = xml.indexOf(">", nextClose);
      i = closeEnd >= 0 ? closeEnd + 1 : nextClose + tag.length + 3;
      if (depth === 0) return i;
    }
  }
  return xml.length;
}

function paragraphText(xml: string): string {
  const parts: string[] = [];
  const re = /<w:t\b[^>]*>([\s\S]*?)<\/w:t>|<w:tab\/>|<w:br\/>/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(xml))) {
    parts.push(match[1] == null ? " " : decodeXml(match[1]));
  }
  return parts.join("").replace(/\s+/g, " ").trim();
}

function tableToRows(xml: string): string[][] {
  const rows: string[][] = [];
  let i = 0;
  while (i < xml.length) {
    const tr = indexOfTag(xml, "w:tr", i);
    if (tr < 0) break;
    const trEnd = findTagEnd(xml, tr, "w:tr");
    const rowXml = xml.slice(tr, trEnd);
    const cells: string[] = [];
    let c = 0;
    while (c < rowXml.length) {
      const tc = indexOfTag(rowXml, "w:tc", c);
      if (tc < 0) break;
      const tcEnd = findTagEnd(rowXml, tc, "w:tc");
      cells.push(paragraphText(rowXml.slice(tc, tcEnd)));
      c = tcEnd;
    }
    rows.push(cells);
    i = trEnd;
  }
  return rows;
}

/** Urutan paragraf dan tabel di dokumen Word, supaya parser yang sama dengan Excel bisa membaca form. */
export function docxToGrid(xml: string): string[][] {
  const bodyStart = xml.indexOf("<w:body");
  const body = bodyStart >= 0 ? xml.slice(bodyStart) : xml;
  const rows: string[][] = [];
  let i = 0;
  while (i < body.length) {
    const paragraph = indexOfTag(body, "w:p", i);
    const table = indexOfTag(body, "w:tbl", i);
    if (paragraph < 0 && table < 0) break;
    if (table >= 0 && (paragraph < 0 || table < paragraph)) {
      const end = findTagEnd(body, table, "w:tbl");
      rows.push(...tableToRows(body.slice(table, end)));
      i = end;
      continue;
    }
    const end = findTagEnd(body, paragraph, "w:p");
    const text = paragraphText(body.slice(paragraph, end));
    if (text) rows.push([text]);
    i = end;
  }
  return rows;
}

export async function readDocxGrid(buffer: Buffer): Promise<string[][]> {
  const zip = await JSZip.loadAsync(buffer);
  const file = zip.file("word/document.xml");
  if (!file) throw new Error("File Word tidak berisi dokumen");
  return docxToGrid(await file.async("string"));
}

function sheetRows(sheet: XLSX.WorkSheet): string[][] {
  return XLSX.utils.sheet_to_json(sheet, {
    header: 1,
    raw: false,
    defval: "",
    blankrows: false,
  }) as string[][];
}

function matchByName<T extends { name: string }>(
  items: T[],
  raw: string,
): T | null {
  const needle = norm(raw);
  if (!needle) return null;
  return (
    items.find((item) => norm(item.name) === needle) ??
    items.find((item) => norm(item.name).includes(needle) || needle.includes(norm(item.name))) ??
    null
  );
}

function matchProject(projects: KpiProject[], raw: string): KpiProject | null {
  const needle = norm(raw);
  if (!needle) return null;
  return (
    projects.find((item) => norm(item.code) === needle || norm(item.title) === needle) ??
    projects.find(
      (item) => norm(item.title).includes(needle) || needle.includes(norm(item.code)),
    ) ??
    null
  );
}

export function importActivitiesFromExcel(
  buffer: Buffer,
  input: {
    departmentId: string;
    frequency?: string | null;
    defaultAssigneeStaffId?: string | null;
  },
): {
  activities: KpiActivity[];
  skipped: number;
  warnings: string[];
  error?: string;
} {
  if (buffer.length > MAX_BYTES) {
    return {
      activities: [],
      skipped: 0,
      warnings: [],
      error: "File terlalu besar. Maksimal 5MB.",
    };
  }
  const department = getDepartment(input.departmentId);
  if (!department) {
    return {
      activities: [],
      skipped: 0,
      warnings: [],
      error: "Departemen tidak ditemukan",
    };
  }
  const frequency = FREQUENCIES.includes(input.frequency as KpiActivityFrequency)
    ? (input.frequency as KpiActivityFrequency)
    : "daily";

  const jobList = parseJobListWorkbook(buffer);
  if (!jobList.error) {
    return importJobListActivities(jobList, department, frequency, input.defaultAssigneeStaffId ?? null);
  }

  let workbook: XLSX.WorkBook;
  try {
    workbook = XLSX.read(buffer, { type: "buffer", cellDates: false });
  } catch {
    return {
      activities: [],
      skipped: 0,
      warnings: [],
      error: "File Excel tidak bisa dibaca. Simpan sebagai .xlsx lalu unggah lagi.",
    };
  }

  const warnings: string[] = [];
  const drafts: Draft[] = [];
  for (const name of workbook.SheetNames) {
    if (isIgnoredSheet(name)) continue;
    const parsed = parseActivityGrid(name, sheetRows(workbook.Sheets[name]));
    drafts.push(...parsed.drafts);
    warnings.push(...parsed.warnings);
    if (drafts.length >= MAX_ROWS) break;
  }
  if (drafts.length === 0) {
    return emptyImport(warnings);
  }
  return saveActivityDrafts(
    drafts,
    warnings,
    department,
    frequency,
    input.defaultAssigneeStaffId ?? null,
  );
}

export async function importActivitiesFromUpload(
  buffer: Buffer,
  filename: string,
  input: {
    departmentId: string;
    frequency?: string | null;
    defaultAssigneeStaffId?: string | null;
  },
): Promise<{
  activities: KpiActivity[];
  skipped: number;
  warnings: string[];
  error?: string;
}> {
  const name = filename.toLowerCase();
  if (name.endsWith(".docx")) return importActivitiesFromWord(buffer, input);
  return importActivitiesFromExcel(buffer, input);
}

async function importActivitiesFromWord(
  buffer: Buffer,
  input: {
    departmentId: string;
    frequency?: string | null;
    defaultAssigneeStaffId?: string | null;
  },
): Promise<{
  activities: KpiActivity[];
  skipped: number;
  warnings: string[];
  error?: string;
}> {
  if (buffer.length > MAX_BYTES) {
    return {
      activities: [],
      skipped: 0,
      warnings: [],
      error: "File terlalu besar. Maksimal 5MB.",
    };
  }
  const department = getDepartment(input.departmentId);
  if (!department) {
    return {
      activities: [],
      skipped: 0,
      warnings: [],
      error: "Departemen tidak ditemukan",
    };
  }
  const frequency = FREQUENCIES.includes(input.frequency as KpiActivityFrequency)
    ? (input.frequency as KpiActivityFrequency)
    : "daily";
  let rows: string[][];
  try {
    rows = await readDocxGrid(buffer);
  } catch {
    return {
      activities: [],
      skipped: 0,
      warnings: [],
      error: "File Word tidak bisa dibaca. Simpan sebagai .docx lalu unggah lagi.",
    };
  }
  const parsed = parseActivityGrid("Dokumen", rows);
  if (parsed.drafts.length === 0) return emptyImport(parsed.warnings);
  return saveActivityDrafts(
    parsed.drafts,
    parsed.warnings,
    department,
    frequency,
    input.defaultAssigneeStaffId ?? null,
  );
}

function importJobListActivities(
  parsed: ReturnType<typeof parseJobListWorkbook>,
  department: Department,
  frequency: KpiActivityFrequency,
  defaultAssigneeStaffId: string | null,
) {
  if (parsed.rows.length === 0) {
    return emptyImport([]);
  }
  const staff = listStaff(true).filter((item) => item.departmentId === department.id);
  const named = parsed.personName
    ? staff.find((item) => {
        const name = item.name.toLowerCase();
        const needle = parsed.personName.toLowerCase();
        return name === needle || name.includes(needle) || needle.includes(name);
      }) ?? null
    : null;
  const timingStaff =
    named && usesJobListTiming(named)
      ? named
      : staff.find((item) => usesJobListTiming(item)) ?? null;
  const drafts: Draft[] = parsed.rows.map((row) => ({
    title: row.title,
    description: row.notes,
    status: mapJobListActivityStatus(row.statusRaw),
    activityDate: row.date,
    assigneeName: named?.name || timingStaff?.name || "",
    functionName: "",
    projectName: row.projectName,
    scoreRuleName: row.scoreRuleName,
    startTime: row.startTime,
    endTime: row.endTime,
    priority: row.priority,
    unit: row.unit,
  }));
  return saveActivityDrafts(
    drafts,
    [],
    department,
    frequency,
    named?.id ?? timingStaff?.id ?? defaultAssigneeStaffId,
  );
}

function emptyImport(warnings: string[]) {
  return {
    activities: [] as KpiActivity[],
    skipped: 0,
    warnings,
    error:
      "Tidak ada baris kegiatan. Isi minimal judul atau nama customer. Kolom lain boleh dikosongkan.",
  };
}

function reportHasContent(detail: DailyReportDetail | null | undefined): boolean {
  if (!detail) return false;
  const fields = [
    detail.nama,
    detail.areaHariIni,
    detail.hariKe,
    detail.wilayah,
    detail.kota,
    detail.channelUtama,
    detail.hari,
    detail.visitAktual,
    detail.followUpAktual,
    detail.quotationAktual,
    detail.newJabodetabekAktual,
    detail.newJabodetabekName,
    detail.newLuarKotaAktual,
    detail.newLuarKotaName,
    detail.contactAktual,
    detail.leadJabodetabekAktual,
    detail.leadLuarKotaAktual,
    detail.omsetTotal,
    detail.omsetTarget,
    detail.omsetKurangHari,
    detail.omsetKurangBulan,
  ];
  if (fields.some((value) => value.trim())) return true;
  return (
    detail.visits.some((row) => row.customer.trim()) ||
    detail.contacts.some((row) => row.customer.trim()) ||
    detail.deals.some((row) => row.customer.trim() || row.product.trim()) ||
    detail.plans.some((row) => row.place.trim() || row.purpose.trim()) ||
    detail.followUps.some((row) => row.priority.trim() || row.reason.trim()) ||
    detail.prospects.some((row) => row.name.trim())
  );
}

function saveActivityDrafts(
  drafts: Draft[],
  warnings: string[],
  department: Department,
  frequency: KpiActivityFrequency,
  defaultAssigneeStaffId: string | null,
) {
  const allStaff = listStaff(true);
  const staff = allStaff.filter((item) => item.departmentId === department.id);
  const otherDeptStaff = allStaff.filter(
    (item) => item.departmentId !== department.id,
  );
  const functions = listKpiFunctions(true, department.id);
  const projects = listKpiProjects(department.id);
  const scoreRules = uniqueDepartmentScoreRules(
    listKpiScoreIndicators(department.id).filter((item) => item.active),
  );
  const byKey = new Map<string, KpiActivity>();
  for (const item of listKpiActivities(department.id)) {
    byKey.set(
      duplicateKey(item.title, item.activityDate, item.status, item.frequency),
      item,
    );
    if (item.detail) {
      byKey.set(
        duplicateKey(
          item.title,
          item.detail.tanggal || null,
          item.status,
          item.frequency,
        ),
        item,
      );
    }
  }
  const seen = new Set<string>();
  let skipped = 0;
  let blankReports = 0;
  const ready: Array<Parameters<typeof upsertKpiActivity>[0]> = [];

  for (const draft of drafts.slice(0, MAX_ROWS)) {
    if (draft.detail && !reportHasContent(draft.detail)) {
      blankReports += 1;
      continue;
    }
    const assignee =
      resolveStaff(staff, draft.assigneeName, warnings) ??
      (defaultAssigneeStaffId
        ? staff.find((item) => item.id === defaultAssigneeStaffId) ?? null
        : null);
    const kpiFunction = resolveFunction(functions, draft.functionName, warnings);
    const project = resolveProject(projects, draft.projectName, warnings);
    const scoreRule = resolveScoreRule(
      scoreRules,
      functions,
      draft.scoreRuleName,
      warnings,
    );
    const collaboratorStaffIds = project
      ? (project.collaboratorStaffIds ?? []).filter(
          (id) => id !== (assignee?.id ?? null),
        )
      : resolveCollaborators(
          otherDeptStaff,
          staff,
          draft.collaboratorNames ?? "",
          assignee?.id ?? null,
          warnings,
        );
    const description = project
      ? composeActivityDescription(
          activityCompanyName(project.description),
          activityRemarkText(
            normalizeImportedCompany(draft.description, warnings),
          ),
        )
      : normalizeImportedCompany(draft.description, warnings);
    const key = duplicateKey(draft.title, draft.activityDate, draft.status, frequency);
    const previous = byKey.get(key);
    if ((previous && reportHasContent(previous.detail)) || seen.has(key)) {
      skipped += 1;
      continue;
    }
    seen.add(key);
    ready.push({
      ...(previous ? { id: previous.id } : {}),
      title: draft.title,
      departmentId: department.id,
      description,
      status: draft.status,
      frequency,
      activityDate: draft.activityDate,
      startTime: draft.startTime ?? "",
      endTime: draft.endTime ?? "",
      priority: draft.priority ?? "",
      unit: draft.unit ?? "",
      ...(project
        ? assessmentFromProject(project)
        : assessmentFromPriority({
            priority: draft.priority,
            dueDate: draft.activityDate,
            completedDate: draft.activityDate,
            status: draft.status,
          })),
      assigneeStaffId: assignee?.id ?? null,
      kpiFunctionId: project
        ? project.kpiFunctionId
        : (kpiFunction?.id ?? scoreRule?.kpiFunctionId ?? null),
      scoreIndicatorId: project
        ? project.scoreIndicatorId || scoreRule?.id || null
        : (scoreRule?.id ?? null),
      projectId: project?.id ?? null,
      ...(collaboratorStaffIds.length > 0 || !previous
        ? { collaboratorStaffIds }
        : {}),
      ...(draft.detail ? { detail: draft.detail } : {}),
    });
  }

  if (ready.length === 0) {
    return {
      activities: [] as KpiActivity[],
      skipped,
      warnings,
      error:
        blankReports > 0
          ? "Isi laporan di Word masih kosong. Ganti garis bawah nama, customer, deal, dan rencana, simpan, lalu unggah lagi."
          : "Semua baris sudah ada, tidak ada kegiatan baru.",
    };
  }

  try {
    const activities = getDb().transaction(() => {
      const saved: KpiActivity[] = [];
      for (const row of ready) {
        const result = upsertKpiActivity(row);
        if ("error" in result) throw new Error(result.error);
        saved.push(result);
      }
      return saved;
    })();
    return { activities, skipped, warnings };
  } catch (err) {
    const message = err instanceof Error ? err.message : "Gagal menyimpan kegiatan";
    return { activities: [] as KpiActivity[], skipped, warnings, error: message };
  }
}

function duplicateKey(
  title: string,
  date: string | null,
  status: string,
  frequency: string,
): string {
  return `${norm(title)}|${date ?? ""}|${status}|${frequency}`;
}

function splitCollaboratorNames(raw: string): string[] {
  return raw
    .split(/[,;/\n]+|\s+dan\s+/i)
    .map((part) => part.trim())
    .filter((part) => part && !isPlaceholder(part));
}

function matchCollaborator(
  staff: StaffMember[],
  raw: string,
): StaffMember | "ambiguous" | null {
  const needle = norm(raw);
  if (!needle) return null;
  const exact = staff.filter(
    (item) => norm(item.name) === needle || norm(item.employeeCode) === needle,
  );
  if (exact.length === 1) return exact[0];
  if (exact.length > 1) return "ambiguous";
  const partial = staff.filter((item) => {
    const name = norm(item.name);
    return name.includes(needle) || needle.includes(name);
  });
  if (partial.length === 1) return partial[0];
  if (partial.length > 1) return "ambiguous";
  return null;
}

function resolveCollaborators(
  otherDeptStaff: StaffMember[],
  departmentStaff: StaffMember[],
  raw: string,
  assigneeStaffId: string | null,
  warnings: string[],
): string[] {
  const ids: string[] = [];
  for (const name of splitCollaboratorNames(raw)) {
    const found = matchCollaborator(otherDeptStaff, name);
    if (found === "ambiguous") {
      const warning = `Kerjasama "${name}" cocok ke lebih dari satu karyawan, dikosongkan. Isi saat edit.`;
      if (!warnings.includes(warning)) warnings.push(warning);
      continue;
    }
    if (!found) {
      const sameDept = matchCollaborator(departmentStaff, name);
      const warning =
        sameDept && sameDept !== "ambiguous"
          ? `Kerjasama "${name}" harus karyawan departemen lain, dikosongkan. Isi saat edit.`
          : `Kerjasama "${name}" tidak ditemukan, dikosongkan. Isi saat edit.`;
      if (!warnings.includes(warning)) warnings.push(warning);
      continue;
    }
    if (assigneeStaffId && found.id === assigneeStaffId) continue;
    if (!ids.includes(found.id)) ids.push(found.id);
  }
  return ids;
}

function normalizeImportedCompany(description: string, warnings: string[]) {
  const company = activityCompanyName(description);
  if (!company) return description;
  const entity = findEntityByName(company);
  if (entity) {
    return composeActivityDescription(entity.name, activityRemarkText(description));
  }
  const warning = `Company "${company}" belum ada di master entity.`;
  if (!warnings.includes(warning)) warnings.push(warning);
  return description;
}

function resolveStaff(
  staff: StaffMember[],
  name: string,
  warnings: string[],
): StaffMember | null {
  if (!name.trim()) return null;
  const found = matchByName(staff, name);
  if (!found && !warnings.some((item) => item.includes(name))) {
    warnings.push(`PIC "${name}" tidak ditemukan di departemen ini, dikosongkan.`);
  }
  return found;
}

function resolveFunction(
  functions: KpiFunction[],
  name: string,
  warnings: string[],
): KpiFunction | null {
  if (!name.trim()) return null;
  const found = matchByName(functions, name);
  if (!found && !warnings.some((item) => item.includes(name))) {
    warnings.push(`Fungsi KPI "${name}" tidak dikenali, dikosongkan.`);
  }
  return found;
}

function resolveProject(
  projects: KpiProject[],
  name: string,
  warnings: string[],
): KpiProject | null {
  if (!name.trim()) return null;
  const found = matchProject(projects, name);
  if (!found && !warnings.some((item) => item.includes(name))) {
    warnings.push(`Project "${name}" tidak dikenali, dikosongkan.`);
  }
  return found;
}

function scoreRuleKeys(
  indicator: KpiScoreIndicator,
  functions: KpiFunction[],
): string[] {
  const fn = functions.find((item) => item.id === indicator.kpiFunctionId);
  const code = indicator.config.code?.trim() || "";
  const label = scoreRuleDisplayLabel(indicator.id, [indicator], functions);
  const keys = [indicator.name, label];
  if (code) {
    keys.push(code, `${code} ${indicator.name}`, `${code} · ${indicator.name}`);
  }
  if (fn) keys.push(`${fn.name} ${indicator.name}`);
  return keys.map((item) => norm(item)).filter(Boolean);
}

function matchScoreRule(
  indicators: KpiScoreIndicator[],
  functions: KpiFunction[],
  raw: string,
): KpiScoreIndicator | null {
  const needle = norm(raw);
  if (!needle) return null;
  const exact = indicators.filter((item) =>
    scoreRuleKeys(item, functions).some((key) => key === needle),
  );
  if (exact.length === 1) return exact[0];
  if (exact.length > 1) {
    const wide = exact.filter((item) => !item.jabatanId);
    return wide[0] ?? exact[0];
  }
  const partial = indicators.filter((item) =>
    scoreRuleKeys(item, functions).some(
      (key) => key.includes(needle) || needle.includes(key),
    ),
  );
  if (partial.length === 1) return partial[0];
  return null;
}

export function resolveScoreRule(
  indicators: KpiScoreIndicator[],
  functions: KpiFunction[],
  name: string,
  warnings: string[],
): KpiScoreIndicator | null {
  if (!name.trim()) return null;
  const found = matchScoreRule(indicators, functions, name);
  if (!found && !warnings.some((item) => item.includes(name))) {
    warnings.push(`Aturan skor KPI "${name}" tidak dikenali, dikosongkan.`);
  }
  return found;
}

function aoa(rows: string[][]): XLSX.WorkSheet {
  return XLSX.utils.aoa_to_sheet(rows);
}

export function departmentTemplateLookup(departmentId: string) {
  const functions = listKpiFunctions(true, departmentId);
  const indicators = uniqueDepartmentScoreRules(
    listKpiScoreIndicators(departmentId).filter((item) => item.active),
  );
  return {
    projects: listKpiProjects(departmentId).map((project) => ({
      code: project.code,
      title: project.title,
    })),
    scoreRules: indicators.map((item) =>
      scoreRuleDisplayLabel(item.id, indicators, functions),
    ),
  };
}

export function buildActivityImportTemplate(
  kind: ActivityTemplateKind,
  variant: "default" | "wisnu" = "default",
  lookup?: {
    projects?: Array<{ code: string; title: string }>;
    scoreRules?: string[];
  },
): Buffer {
  const wb = XLSX.utils.book_new();
  if (kind === "it" && variant === "wisnu") {
    XLSX.utils.book_append_sheet(wb, aoa(wisnuItRows()), "Activity Daily");
  } else if (kind === "it") {
    XLSX.utils.book_append_sheet(wb, aoa(itRows()), "Activity Daily");
  } else if (kind === "marketing") {
    XLSX.utils.book_append_sheet(wb, aoa(salesVisitRows()), "Sales Kunjungan");
    XLSX.utils.book_append_sheet(wb, aoa(dealRows("Nama Sales")), "Sales Deal");
    XLSX.utils.book_append_sheet(wb, aoa(salesPlanRows()), "Sales Rencana");
    XLSX.utils.book_append_sheet(wb, aoa(marketingContactRows()), "Marketing Komunikasi");
    XLSX.utils.book_append_sheet(wb, aoa(dealRows("Nama Staff")), "Marketing Deal");
    XLSX.utils.book_append_sheet(wb, aoa(marketingPlanRows()), "Marketing Rencana");
  } else {
    XLSX.utils.book_append_sheet(wb, aoa(genericRows()), "Kegiatan");
  }
  XLSX.utils.book_append_sheet(wb, aoa(guideRows(kind)), "Petunjuk");
  const lookupRows = templateLookupRows(lookup);
  if (lookupRows.length > 1) {
    XLSX.utils.book_append_sheet(wb, aoa(lookupRows), "Daftar");
  }
  return XLSX.write(wb, { type: "buffer", bookType: "xlsx" }) as Buffer;
}

function templateLookupRows(lookup?: {
  projects?: Array<{ code: string; title: string }>;
  scoreRules?: string[];
}): string[][] {
  const projects = lookup?.projects ?? [];
  const scoreRules = lookup?.scoreRules ?? [];
  const rows: string[][] = [["Project", "Aturan skor KPI"]];
  const count = Math.max(projects.length, scoreRules.length);
  for (let index = 0; index < count; index += 1) {
    const project = projects[index];
    rows.push([
      project ? `${project.code} — ${project.title}` : "",
      scoreRules[index] ?? "",
    ]);
  }
  return rows;
}

export function templateFilename(
  kind: ActivityTemplateKind,
  dept: Department,
  variant: "default" | "wisnu" = "default",
): string {
  if (variant === "wisnu") return "template-kegiatan-wisnu.xlsx";
  const slug = dept.code.toLowerCase().replace(/[^a-z0-9]+/g, "-") || kind;
  return `template-kegiatan-${slug}.xlsx`;
}

function blank(count: number, width: number): string[][] {
  return Array.from({ length: count }, (_, index) => {
    const row = Array.from({ length: width }, () => "");
    row[0] = String(index + 1);
    return row;
  });
}

function itRows(): string[][] {
  return [
    ["Activity Daily"],
    ["Date", ""],
    ["No", "Activity", "Company", "Status", "Remarks", "Project", "Aturan skor KPI"],
    ...blank(8, 7),
    ["Pekerjaan Pending"],
    ...blank(8, 7),
  ];
}

/** Template Activity Daily khusus user Wisnu: satu baris per nomor urut. */
function wisnuItRows(): string[][] {
  return [
    ["Activity Daily Divisi IT"],
    ["Date", ""],
    [
      "No",
      "Activity",
      "Company",
      "Kerjasama Dept Lain",
      "Status",
      "Remarks",
      "Project",
      "Aturan skor KPI",
    ],
    ...blank(12, 8),
    ["Pekerjaan Pending"],
    ...blank(8, 8),
  ];
}

function salesVisitRows(): string[][] {
  return [
    ["FORM LAPORAN HARIAN -- SALES LAPANGAN"],
    ["Nama Sales", "", "Tanggal", ""],
    ["Area Hari Ini", "", "Wilayah", "", "Kota", ""],
    [],
    ["B. DETAIL KUNJUNGAN"],
    [
      "Nama Customer",
      "Area",
      "Jenis",
      "Kunjungan Ke",
      "Status Saat Ini",
      "Hasil / Respon Customer",
      "Next Action",
      "Project",
      "Aturan skor KPI",
    ],
    ...Array.from({ length: 8 }, () => ["", "", "Visit", "", "", "", "", "", ""]),
  ];
}

function dealRows(nameLabel: string): string[][] {
  return [
    ["C. DEAL / PO YANG DIDAPAT"],
    [nameLabel, "", "Tanggal", ""],
    [
      "No",
      "Nama Customer",
      "Area",
      "Produk Terjual",
      "Qty",
      "Omset (Rp)",
      "Project",
      "Aturan skor KPI",
    ],
    ...blank(6, 8),
  ];
}

function salesPlanRows(): string[][] {
  return [
    ["D. RENCANA BESOK"],
    ["Nama Sales", "", "Tanggal", ""],
    ["Jam", "Area / Customer", "Tujuan Kunjungan"],
    ["08:00", "", ""],
    ["10:00", "", ""],
    ["13:00", "", ""],
    ["15:00", "", ""],
  ];
}

function marketingContactRows(): string[][] {
  return [
    ["FORM LAPORAN HARIAN -- MARKETING / IN-HOUSE SALES"],
    ["Nama Staff", "", "Tanggal", "", "Channel Utama", ""],
    [],
    ["B. DETAIL KOMUNIKASI"],
    [
      "Nama Customer",
      "Area",
      "Channel",
      "Status Saat Ini",
      "Hasil / Respon Customer",
      "Next Action",
      "Project",
      "Aturan skor KPI",
    ],
    ...Array.from({ length: 10 }, () => ["", "", "", "", "", "", "", ""]),
  ];
}

function marketingPlanRows(): string[][] {
  return [
    ["D. RENCANA BESOK"],
    ["Nama Staff", "", "Tanggal", ""],
    ["Follow-up Customer Existing"],
    ["Prioritas Follow-up", "Alasan / Target"],
    ["", ""],
    ["", ""],
    ["", ""],
    ["Prospek Baru"],
    ["No", "Nama Prospek Baru", "Sumber", "Rencana Pendekatan"],
    ...blank(3, 4),
  ];
}

function genericRows(): string[][] {
  return [
    ["Tanggal", ""],
    [
      "Judul",
      "Detail",
      "Status",
      "Tanggal",
      "PIC",
      "Fungsi KPI",
      "Project",
      "Aturan skor KPI",
      "Perusahaan",
    ],
    ...Array.from({ length: 12 }, () => ["", "", "", "", "", "", "", "", ""]),
  ];
}

function guideRows(kind: ActivityTemplateKind): string[][] {
  const lines = [
    "Kolom yang tidak dipakai boleh dikosongkan.",
    "Baris tanpa judul atau nama customer diabaikan.",
    "Status boleh Done/Selesai, Pending/Berjalan, atau Batal. Kosong = mengikuti bagian (pending, rencana, atau deal).",
    "Foto, dokumen, fungsi KPI, project, aturan skor KPI, dan PIC boleh kosong.",
    "PIC, fungsi, project, dan aturan skor KPI diisi nama yang sudah ada di departemen. Jika tidak ketemu, kegiatan tetap masuk tanpa tautan itu.",
    "Kolom Project diisi kode atau judul project. Jika terisi, kegiatan masuk sebagai Proyek dan aturan skor mengikuti project.",
    "Kolom Aturan skor KPI diisi nama aturan departemen. Dipakai jika kegiatan Non proyek, atau jika project belum punya aturan.",
    "Mengunggah file yang sama dua kali tidak membuat kegiatan dobel.",
  ];
  if (kind === "it") {
    lines.push(
      "Template IT: isi Activity. Company, Status, dan Remarks boleh kosong. Bagian Pekerjaan Pending masuk sebagai kegiatan berjalan.",
      "Kerjasama Dept Lain diisi nama karyawan departemen lain. Boleh kosong, lalu dilengkapi saat edit kegiatan. Beberapa nama dipisah koma.",
    );
    lines.push(
      "Setiap nomor urut menjadi satu kegiatan. Status Done/Selesai = selesai. Status lain atau kosong mengikuti bagian laporan.",
    );
  } else if (kind === "marketing") {
    lines.push(
      "Template marketing mengikuti form sales lapangan dan marketing in-house. Sheet yang tidak dipakai biarkan kosong.",
    );
    lines.push(
      "Status saat ini: PROSPECT, DISCOVERY, NEGOTIATION, WIN, atau LOST. WIN = selesai, LOST = batal.",
    );
  } else {
    lines.push(
      "Template umum: wajib isi Judul. Detail, status, tanggal, PIC, fungsi, project, aturan skor KPI, dan perusahaan boleh kosong.",
    );
  }
  return lines.map((line) => [line]);
}

import {
  buildActivityRows,
  isActivityPending,
  type WorkReportRow,
} from "./work-report";
import type {
  Department,
  KpiActivity,
  KpiFunction,
  KpiProject,
  StaffMember,
} from "./types";

export type ActivityExportProgress = "all" | "pending" | "done";

export function parseActivityExportDate(raw: string | null) {
  if (!raw || !/^\d{4}-\d{2}-\d{2}$/.test(raw)) return "";
  return raw;
}

export function activityReportDate(activity: KpiActivity) {
  return activity.activityDate || activity.createdAt.slice(0, 10);
}

export function periodExportLabel(from: string, to: string) {
  if (from && to) return `${formatExportDate(from)} – ${formatExportDate(to)}`;
  if (from) return `Mulai ${formatExportDate(from)}`;
  if (to) return `Sampai ${formatExportDate(to)}`;
  return "Semua tanggal";
}

function formatExportDate(value: string) {
  const [year, month, day] = value.split("-");
  if (!year || !month || !day) return value;
  return `${day}/${month}/${year}`;
}

export function parseActivityExportProgress(
  raw: string | null,
): ActivityExportProgress {
  if (raw === "pending" || raw === "done" || raw === "all") return raw;
  return "all";
}

export function progressExportLabel(progress: ActivityExportProgress) {
  if (progress === "pending") return "Belum selesai";
  if (progress === "done") return "Selesai";
  return "Semua status";
}

/** Nama karyawan di judul laporan: PIC kegiatan, atau akun yang mencetak. */
export function activityReportPersonLabel(input: {
  activities: Array<{ assigneeStaffId: string | null }>;
  staff: Array<{ id: string; name: string }>;
  userName: string;
  staffId?: string | null;
}) {
  const ids = Array.from(
    new Set(
      input.activities
        .map((activity) => activity.assigneeStaffId)
        .filter((id): id is string => Boolean(id)),
    ),
  );
  const names = ids
    .map((id) => input.staff.find((member) => member.id === id)?.name?.trim() || "")
    .filter(Boolean);
  if (names.length === 1) return names[0];
  if (names.length > 1) return names.join(", ");
  const self = input.staffId
    ? input.staff.find((member) => member.id === input.staffId)
    : null;
  return self?.name?.trim() || input.userName.trim() || "—";
}

export function filterActivitiesForExport(
  activities: KpiActivity[],
  progress: ActivityExportProgress,
  from: string,
  to: string,
): KpiActivity[] {
  let list = activities;
  if (from) {
    list = list.filter((a) => activityReportDate(a) >= from);
  }
  if (to) {
    list = list.filter((a) => activityReportDate(a) <= to);
  }
  if (progress === "pending") {
    list = list.filter((a) => isActivityPending(a.status));
  } else if (progress === "done") {
    list = list.filter((a) => a.status === "done");
  }
  return list;
}

export type ActivityReportGroup = {
  id: string;
  label: string;
  rows: WorkReportRow[];
};

function isPendingReportTitle(title: string) {
  return /^pending\b/i.test(title.trim());
}

export function buildActivityReportGroups(
  activities: KpiActivity[],
  departments: Department[],
  staff: StaffMember[],
  projects: KpiProject[],
  functions: KpiFunction[],
): ActivityReportGroup[] {
  const daily = activities.filter((a) => !isPendingReportTitle(a.title));
  const pending = activities.filter((a) => isPendingReportTitle(a.title));
  const groups: ActivityReportGroup[] = [];
  if (daily.length > 0 || pending.length === 0) {
    groups.push({
      id: "kegiatan",
      label: "Kegiatan",
      rows: buildActivityRows(
        daily,
        departments,
        staff,
        projects,
        functions,
      ),
    });
  }
  if (pending.length > 0) {
    groups.push({
      id: "pending",
      label: "Pekerjaan Pending",
      rows: buildActivityRows(
        pending,
        departments,
        staff,
        projects,
        functions,
      ),
    });
  }
  return groups;
}

export function activityReportSheetRows(
  groups: ActivityReportGroup[],
  meta: {
    title: string;
    departmentLabel: string;
    employeeName: string;
    username: string;
    periodLabel: string;
    progressLabel: string;
    generatedAt: string;
  },
) {
  const header = [
    "No",
    "Judul",
    "Entity",
    "Remark / Deskripsi",
    "Status",
    "Tanggal",
    "PIC",
    "Fungsi KPI",
    "Project",
    "Departemen",
    "Foto",
    "Dokumen",
  ];
  const body: (string | number)[][] = [];
  let n = 1;
  for (const g of groups) {
    body.push([g.label]);
    if (g.rows.length === 0) {
      body.push(["", "(kosong)"]);
      continue;
    }
    for (const r of g.rows) {
      body.push([
        n,
        r.title,
        r.companyLabel,
        r.remarkLabel,
        r.statusLabel,
        r.dateLabel,
        r.picLabel,
        r.functionLabel,
        r.projectLabel,
        r.departmentLabel,
        r.photoUrls.length ? r.photoUrls.length : "",
        r.documents.length
          ? r.documents.map((d) => d.name).join("; ")
          : "",
      ]);
      n += 1;
    }
  }
  return [
    [meta.title],
    ["Departemen", meta.departmentLabel],
    ["Nama karyawan", meta.employeeName],
    ["User", meta.username],
    ["Periode", meta.periodLabel],
    ["Status", meta.progressLabel],
    ["Dicetak", meta.generatedAt],
    [],
    header,
    ...body,
  ];
}

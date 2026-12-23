import { NextRequest, NextResponse } from "next/server";
import * as XLSX from "xlsx";
import {
  canAccessDepartment,
  canViewDepartmentKpi,
  getEffectiveDepartmentScope,
  isStaffDeptKpiLimited,
  SESSION_COOKIE,
} from "@/lib/auth";
import {
  activityReportPersonLabel,
  activityReportSheetRows,
  buildActivityReportGroups,
  filterActivitiesForExport,
  parseActivityExportDate,
  parseActivityExportProgress,
  periodExportLabel,
  progressExportLabel,
} from "@/lib/activity-report";
import { buildActivityReportPdf } from "@/lib/activity-report-pdf";
import { getCompanyName } from "@/lib/branding";
import { buildActivityJobListReport } from "@/lib/job-list";
import { usesJobListTiming } from "@/lib/staff-timing";
import { listKpiActivities, listKpiProjects } from "@/lib/kpi-ops";
import { listKpiScoreIndicators } from "@/lib/kpi-score-ops";
import {
  getUserBySessionToken,
  listDepartments,
  listKpiFunctions,
  listStaff,
} from "@/lib/store";
import { departmentLabel } from "@/lib/work-report";

export const runtime = "nodejs";

function generatedAtLabel() {
  return new Date().toLocaleString("id-ID", {
    dateStyle: "long",
    timeStyle: "short",
  });
}

export async function GET(req: NextRequest) {
  const user = getUserBySessionToken(req.cookies.get(SESSION_COOKIE)?.value);
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!canViewDepartmentKpi(user.role)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const format =
    req.nextUrl.searchParams.get("format") === "pdf" ? "pdf" : "xlsx";
  const from = parseActivityExportDate(req.nextUrl.searchParams.get("from"));
  const to = parseActivityExportDate(req.nextUrl.searchParams.get("to"));
  const progress = parseActivityExportProgress(
    req.nextUrl.searchParams.get("progress"),
  );
  if (!from || !to) {
    return NextResponse.json(
      { error: "Tanggal awal dan tanggal akhir wajib diisi" },
      { status: 400 },
    );
  }
  if (from > to) {
    return NextResponse.json(
      { error: "Tanggal awal tidak boleh setelah tanggal akhir" },
      { status: 400 },
    );
  }
  let departmentId = req.nextUrl.searchParams.get("departmentId") || "";
  const scope = getEffectiveDepartmentScope(user);

  if (scope !== "all") {
    if (scope.length === 0) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    if (!departmentId || !scope.includes(departmentId)) {
      departmentId = scope.length === 1 ? scope[0] : "";
    }
  } else if (isStaffDeptKpiLimited(user.role)) {
    departmentId = user.departmentId || departmentId;
  }

  if (!departmentId) {
    return NextResponse.json(
      { error: "Departemen wajib dipilih" },
      { status: 400 },
    );
  }
  if (!canAccessDepartment(user, departmentId)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const staff = listStaff(true);
  const sessionStaff = user.staffId
    ? staff.find((member) => member.id === user.staffId) ?? null
    : null;
  let scopedActivities = listKpiActivities(departmentId);
  if (
    isStaffDeptKpiLimited(user.role) &&
    user.staffId &&
    usesJobListTiming(sessionStaff, user)
  ) {
    scopedActivities = scopedActivities.filter(
      (activity) =>
        activity.assigneeStaffId === user.staffId ||
        (activity.collaboratorStaffIds ?? []).includes(user.staffId as string),
    );
  }
  const staffId = req.nextUrl.searchParams.get("staffId") || "";
  if (staffId && !isStaffDeptKpiLimited(user.role)) {
    const selected = staff.find((member) => member.id === staffId);
    if (!selected || selected.departmentId !== departmentId) {
      return NextResponse.json(
        { error: "Karyawan tidak ditemukan di departemen ini" },
        { status: 400 },
      );
    }
    scopedActivities = scopedActivities.filter(
      (activity) =>
        activity.assigneeStaffId === staffId ||
        (activity.collaboratorStaffIds ?? []).includes(staffId),
    );
  }
  const activities = filterActivitiesForExport(
    scopedActivities,
    progress,
    from,
    to,
  );
  const projects = listKpiProjects(departmentId);
  const departments = listDepartments(true);
  const functions = listKpiFunctions();
  const indicators = listKpiScoreIndicators(departmentId);
  const groups = buildActivityReportGroups(
    activities,
    departments,
    staff,
    projects,
    functions,
    indicators,
  );

  const deptText = departmentLabel(departmentId, departments);
  const periodText = periodExportLabel(from, to);
  const progressText = progressExportLabel(progress);
  const generatedAt = generatedAtLabel();
  const progressKey = progress;
  const employeeName = activityReportPersonLabel({
    activities,
    staff,
    userName: user.name,
    staffId: user.staffId,
  });
  const username = user.username || "—";

  const jobListExport =
    format !== "pdf" &&
    (usesJobListTiming(sessionStaff, user) ||
      (activities.length > 0 &&
        activities.every((activity) => {
          const owner = staff.find((member) => member.id === activity.assigneeStaffId);
          return usesJobListTiming(owner);
        })));
  if (jobListExport) {
    const department = departments.find((item) => item.id === departmentId);
    const buffer = buildActivityJobListReport({
      activities,
      staff,
      projects,
      functions,
      indicators,
      departmentName: department?.name || deptText,
      personName: employeeName,
    });
    const filename = `job-list-kegiatan-${from}-${to}.xlsx`;
    return new NextResponse(new Uint8Array(buffer), {
      headers: {
        "Content-Type":
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="${filename}"`,
      },
    });
  }

  if (format === "pdf") {
    const includeTime = activities.some((activity) => {
      const owner = staff.find((member) => member.id === activity.assigneeStaffId);
      return (
        usesJobListTiming(owner) ||
        Boolean(activity.startTime || activity.endTime)
      );
    });
    const buffer = await buildActivityReportPdf({
      groups,
      companyName: getCompanyName() || "PT SAHABAT JAYA SUKSES",
      departmentLabel: deptText,
      employeeName,
      username,
      periodLabel: periodText,
      progressLabel: progressText,
      generatedAt,
      includeTime,
    });
    const filename = `kegiatan-${from}-${to}-${progressKey}.pdf`;
    return new NextResponse(new Uint8Array(buffer), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="${filename}"`,
      },
    });
  }

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.aoa_to_sheet(
      activityReportSheetRows(groups, {
        title: "Laporan Kegiatan",
        departmentLabel: deptText,
        employeeName,
        username,
        periodLabel: periodText,
        progressLabel: progressText,
        generatedAt,
      }),
    ),
    "Kegiatan",
  );

  const usedSheets = new Set<string>(["Kegiatan"]);
  function uniqueSheet(raw: string) {
    const base =
      raw.replace(/[\\/?*[\]]/g, " ").trim().slice(0, 31) || "Sheet";
    let name = base;
    let i = 2;
    while (usedSheets.has(name)) {
      const suffix = ` (${i})`;
      name = `${base.slice(0, Math.max(1, 31 - suffix.length))}${suffix}`;
      i += 1;
    }
    usedSheets.add(name);
    return name;
  }

  for (const g of groups) {
    const rows = [
      [g.label],
      [`${g.rows.length} kegiatan · ${progressText}`],
      [],
      [
        "No",
        "Judul",
        "Entity",
        "Remark / Deskripsi",
        "Status",
        "Tanggal",
        "Waktu",
        "Prioritas",
        "Unit",
        "PIC",
        "Fungsi KPI",
        "Project",
        "Aturan skor KPI",
        "Foto",
        "Dokumen",
      ],
      ...(g.rows.length
        ? g.rows.map((r, i) => {
            const activity = activities.find((item) => item.id === r.id);
            return [
            i + 1,
            r.title,
            r.companyLabel,
            r.remarkLabel,
            r.statusLabel,
            r.dateLabel,
            activity
              ? [activity.startTime, activity.endTime].filter(Boolean).join(" – ")
              : "",
            activity?.priority ?? "",
            activity?.unit ?? "",
            r.picLabel,
            r.functionLabel,
            r.projectLabel,
            r.scoreRuleLabel === "—" ? "" : r.scoreRuleLabel,
            r.photoUrls.length ? r.photoUrls.length : "",
            r.documents.length
              ? r.documents.map((d) => d.name).join("; ")
              : "",
          ];
          })
        : [["", "(belum ada kegiatan)", "", "", "", "", "", "", "", "", "", "", "", "", ""]]),
    ];
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.aoa_to_sheet(rows),
      uniqueSheet(g.label),
    );
  }

  const filename = `kegiatan-${from}-${to}-${progressKey}.xlsx`;
  const buffer = XLSX.write(wb, { type: "buffer", bookType: "xlsx" }) as Buffer;
  return new NextResponse(new Uint8Array(buffer), {
    headers: {
      "Content-Type":
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${filename}"`,
    },
  });
}

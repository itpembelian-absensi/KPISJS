"use client";

import { useRouter } from "next/navigation";
import { ActivityPhotoSlider } from "@/components/ActivityPhotoSlider";
import { ActivityDocumentList } from "@/components/ActivityDocumentList";
import { formatTimeRange } from "@/lib/staff-timing";
import {
  delayCauseLabel,
  difficultyLabel,
  resolvedDifficultyLevel,
} from "@/lib/work-kpi";
import {
  activityCompanyName,
  activityDisplayTitle,
  activityRemarkText,
} from "@/lib/work-report";
import type {
  DailyReportDetail,
  KpiActivity,
  KpiActivityFrequency,
  KpiFunction,
  KpiProject,
  StaffMember,
} from "@/lib/types";

const ACTIVITY_STATUS = {
  planned: "Direncanakan",
  in_progress: "Berjalan",
  done: "Selesai",
  cancelled: "Batal",
} as const;

const ACTIVITY_FREQUENCY: Record<KpiActivityFrequency, string> = {
  daily: "Harian",
  weekly: "Mingguan",
  monthly: "Bulanan",
};

function filled(value: string | undefined): string | null {
  const text = value?.trim() ?? "";
  return text || null;
}

function ReportFacts({
  rows,
}: {
  rows: Array<[string, string | undefined]>;
}) {
  const items = rows.flatMap(([label, value]) => {
    const text = filled(value);
    return text ? [[label, text] as const] : [];
  });
  if (!items.length) return null;
  return (
    <dl className="grid gap-3 sm:grid-cols-2">
      {items.map(([label, text]) => (
        <div key={label}>
          <dt className="text-xs text-ink-muted">{label}</dt>
          <dd className="mt-0.5 font-medium">{text}</dd>
        </div>
      ))}
    </dl>
  );
}

function ReportRows({
  title,
  headers,
  rows,
}: {
  title: string;
  headers: string[];
  rows: string[][];
}) {
  if (!rows.length) return null;
  return (
    <div>
      <p className="text-xs font-medium tracking-wide text-ink-muted uppercase">
        {title}
      </p>
      <div className="mt-2 overflow-x-auto">
        <table className="w-full min-w-[36rem] text-left text-sm">
          <thead>
            <tr className="border-b border-line text-xs text-ink-muted">
              {headers.map((header) => (
                <th key={header} className="py-2 pr-3 font-medium">
                  {header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, index) => (
              <tr key={index} className="border-b border-line align-top">
                {row.map((cell, cellIndex) => (
                  <td key={cellIndex} className="py-2 pr-3">
                    {cell || "—"}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function DailyReportView({ detail }: { detail: DailyReportDetail }) {
  const sales = detail.kind === "sales";
  const visits = detail.visits.filter((row) => filled(row.customer));
  const contacts = detail.contacts.filter((row) => filled(row.customer));
  const deals = detail.deals.filter((row) => filled(row.customer) || filled(row.product));
  const plans = detail.plans.filter((row) => filled(row.place) || filled(row.purpose));
  const followUps = detail.followUps.filter(
    (row) => filled(row.priority) || filled(row.reason),
  );
  const prospects = detail.prospects.filter((row) => filled(row.name));
  const hasSummary = [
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
  ].some((value) => filled(value));
  const hasRows =
    visits.length +
      contacts.length +
      deals.length +
      plans.length +
      followUps.length +
      prospects.length >
    0;

  if (!hasSummary && !hasRows) {
    return (
      <p className="rounded-xl bg-bg-elevated px-3 py-2 text-sm text-ink-muted">
        Isi laporan masih kosong. Di file Word, garis bawah nama, customer, deal,
        dan rencana belum diganti. Isi field itu, simpan, lalu unggah lagi.
      </p>
    );
  }

  return (
    <div className="space-y-4">
      <ReportFacts
        rows={
          sales
            ? [
                ["Nama sales", detail.nama],
                ["Tanggal", detail.tanggal],
                ["Area hari ini", detail.areaHariIni],
                ["Hari ke", detail.hariKe],
                ["Wilayah", detail.wilayah],
                ["Kota", detail.kota],
                ["Visit", detail.visitAktual],
                ["Follow-up", detail.followUpAktual],
                ["Quotation", detail.quotationAktual],
                ["Customer baru Jabodetabek", detail.newJabodetabekAktual],
                ["Nama customer baru Jabodetabek", detail.newJabodetabekName],
                ["Customer baru luar kota", detail.newLuarKotaAktual],
                ["Nama customer baru luar kota", detail.newLuarKotaName],
              ]
            : [
                ["Nama staff", detail.nama],
                ["Tanggal", detail.tanggal],
                ["Channel utama", detail.channelUtama],
                ["Hari", detail.hari],
                ["Total kontak", detail.contactAktual],
                ["Lead Jabodetabek", detail.leadJabodetabekAktual],
                ["Lead luar kota", detail.leadLuarKotaAktual],
              ]
        }
      />
      <ReportRows
        title="Kunjungan"
        headers={["Customer", "Area", "Jenis", "Ke", "Status", "Hasil", "Next action"]}
        rows={visits.map((row) => [
          row.customer,
          row.area,
          row.jenis,
          row.visitNo,
          row.status,
          row.result,
          row.next,
        ])}
      />
      <ReportRows
        title="Komunikasi"
        headers={["Customer", "Area", "Channel", "Status", "Hasil", "Next action"]}
        rows={contacts.map((row) => [
          row.customer,
          row.area,
          row.channel,
          row.status,
          row.result,
          row.next,
        ])}
      />
      <ReportRows
        title="Deal / PO"
        headers={["Customer", "Area", "Produk", "Qty", "Omset"]}
        rows={deals.map((row) => [row.customer, row.area, row.product, row.qty, row.omset])}
      />
      <ReportFacts
        rows={[
          ["Total omset", detail.omsetTotal],
          ["Target omset", detail.omsetTarget],
          ["Kekurangan omset", detail.omsetKurangHari],
          ["Kekurangan omset bulan", detail.omsetKurangBulan],
        ]}
      />
      <ReportRows
        title="Rencana besok"
        headers={["Jam", "Area / customer", "Tujuan"]}
        rows={plans.map((row) => [row.time, row.place, row.purpose])}
      />
      <ReportRows
        title="Follow-up"
        headers={["Prioritas", "Alasan"]}
        rows={followUps.map((row) => [row.priority, row.reason])}
      />
      <ReportRows
        title="Prospek baru"
        headers={["Nama", "Sumber", "Rencana"]}
        rows={prospects.map((row) => [row.name, row.source, row.plan])}
      />
    </div>
  );
}

export function ActivityDetailClient({
  activity,
  project,
  kpiFunction,
  assignee,
  collaborators = [],
}: {
  activity: KpiActivity;
  project: KpiProject | null;
  kpiFunction: KpiFunction | null;
  assignee: StaffMember | null;
  collaborators?: StaffMember[];
}) {
  const router = useRouter();
  const reportDate = activity.detail?.tanggal?.trim() || "";
  const shownDate = activity.detail ? reportDate : activity.activityDate;
  const linkedProject = Boolean(project);
  const workCategory = linkedProject
    ? "Proyek"
    : activity.workCategory;
  const difficultyLevel = linkedProject
    ? project?.difficultyLevel || activity.difficultyLevel
    : activity.difficultyLevel;
  const dueDate = linkedProject
    ? project?.endDate || activity.dueDate
    : activity.dueDate;
  const completedDate = linkedProject
    ? project?.completedDate || activity.completedDate
    : activity.completedDate;
  const delayCause = linkedProject
    ? project?.delayCause || activity.delayCause
    : activity.delayCause;
  const qualityScore = linkedProject
    ? (project?.qualityScore ?? activity.qualityScore)
    : activity.qualityScore;

  function closeView() {
    if (window.history.length > 1) router.back();
    else router.push("/kpi/departments?tab=kegiatan");
  }

  return (
    <div className="space-y-4">
      <div>
        <p
          className="text-sm text-brand"
          style={{ fontFamily: "var(--font-accent), serif" }}
        >
          Detail kegiatan
        </p>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight sm:text-3xl">
          {activityDisplayTitle(activity.title)}
        </h1>
      </div>

      <section className="panel space-y-4 p-4 sm:p-5">
        <dl className="grid gap-3 text-sm sm:grid-cols-2">
          <div>
            <dt className="text-xs text-ink-muted">Status</dt>
            <dd className="mt-0.5 font-medium">
              {ACTIVITY_STATUS[activity.status]}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-ink-muted">Frekuensi</dt>
            <dd className="mt-0.5 font-medium">
              {ACTIVITY_FREQUENCY[activity.frequency || "daily"]}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-ink-muted">Tanggal kegiatan</dt>
            <dd className="mt-0.5 font-medium">
              {shownDate
                ? new Date(shownDate).toLocaleDateString("id-ID")
                : "—"}
            </dd>
          </div>
          {formatTimeRange(activity.startTime, activity.endTime) ? (
            <div>
              <dt className="text-xs text-ink-muted">Waktu</dt>
              <dd className="mt-0.5 font-medium">
                {formatTimeRange(activity.startTime, activity.endTime)}
              </dd>
            </div>
          ) : null}
          {activity.priority ? (
            <div>
              <dt className="text-xs text-ink-muted">Prioritas</dt>
              <dd className="mt-0.5 font-medium">{activity.priority}</dd>
            </div>
          ) : null}
          {activity.unit ? (
            <div>
              <dt className="text-xs text-ink-muted">Unit</dt>
              <dd className="mt-0.5 font-medium">{activity.unit}</dd>
            </div>
          ) : null}
          <div>
            <dt className="text-xs text-ink-muted">Kategori</dt>
            <dd className="mt-0.5 font-medium">{workCategory || "—"}</dd>
          </div>
          <div>
            <dt className="text-xs text-ink-muted">Tingkat kesulitan</dt>
            <dd className="mt-0.5 font-medium">
              {difficultyLabel(
                resolvedDifficultyLevel({
                  kind: "activity",
                  workCategory,
                  difficultyLevel,
                }),
              )}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-ink-muted">Target selesai</dt>
            <dd className="mt-0.5 font-medium">
              {dueDate
                ? new Date(dueDate).toLocaleDateString("id-ID")
                : "—"}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-ink-muted">Selesai aktual</dt>
            <dd className="mt-0.5 font-medium">
              {completedDate
                ? new Date(completedDate).toLocaleDateString("id-ID")
                : "—"}
            </dd>
          </div>
          {delayCause ? (
            <div>
              <dt className="text-xs text-ink-muted">Penyebab keterlambatan</dt>
              <dd className="mt-0.5 font-medium">
                {delayCauseLabel(delayCause)}
              </dd>
            </div>
          ) : null}
          {qualityScore != null ? (
            <div>
              <dt className="text-xs text-ink-muted">Kualitas hasil</dt>
              <dd className="mt-0.5 font-medium">{qualityScore}</dd>
            </div>
          ) : null}
          <div>
            <dt className="text-xs text-ink-muted">Fungsi KPI</dt>
            <dd className="mt-0.5 font-medium">{kpiFunction?.name ?? "—"}</dd>
          </div>
          <div>
            <dt className="text-xs text-ink-muted">PIC</dt>
            <dd className="mt-0.5 font-medium">
              {assignee
                ? `${assignee.name} (${assignee.employeeCode})`
                : activity.detail?.nama?.trim() || "—"}
            </dd>
          </div>
          <div className="sm:col-span-2">
            <dt className="text-xs text-ink-muted">
              Karyawan departemen lain yang terlibat
            </dt>
            <dd className="mt-0.5 font-medium">
              {collaborators.length
                ? collaborators
                    .map((member) => `${member.name} (${member.employeeCode})`)
                    .join(", ")
                : "—"}
            </dd>
          </div>
          <div className="sm:col-span-2">
            <dt className="text-xs text-ink-muted">Project terkait</dt>
            <dd className="mt-0.5 font-medium">
              {project ? `${project.code} — ${project.title}` : "—"}
            </dd>
          </div>
        </dl>

        {activity.detail ? (
          <DailyReportView detail={activity.detail} />
        ) : activity.description ? (
          <div className="space-y-3">
            {activityCompanyName(activity.description) ? (
              <div>
                <p className="text-xs text-ink-muted">Company</p>
                <p className="mt-1 text-sm">
                  {activityCompanyName(activity.description)}
                </p>
              </div>
            ) : null}
            {activityRemarkText(activity.description) ? (
              <div>
                <p className="text-xs text-ink-muted">Remark / Deskripsi</p>
                <p className="mt-1 whitespace-pre-wrap text-sm">
                  {activityRemarkText(activity.description)}
                </p>
              </div>
            ) : null}
          </div>
        ) : null}

        <div>
          <p className="text-xs font-medium tracking-wide text-ink-muted uppercase">
            Foto kegiatan
            {activity.photoUrls?.length
              ? ` (${activity.photoUrls.length})`
              : ""}
          </p>
          {activity.photoUrls?.length ? (
            <div className="mx-auto mt-2 max-w-2xl">
              <ActivityPhotoSlider photos={activity.photoUrls} />
            </div>
          ) : (
            <p className="mt-2 text-sm text-ink-muted">Belum ada foto.</p>
          )}
        </div>

        <div>
          <p className="text-xs font-medium tracking-wide text-ink-muted uppercase">
            Dokumen kegiatan
            {activity.documents?.length
              ? ` (${activity.documents.length})`
              : ""}
          </p>
          {activity.documents?.length ? (
            <div className="mt-2">
              <ActivityDocumentList documents={activity.documents} />
            </div>
          ) : (
            <p className="mt-2 text-sm text-ink-muted">Belum ada dokumen.</p>
          )}
        </div>

        <div className="flex flex-wrap gap-2 border-t border-line pt-4">
          <button
            type="button"
            onClick={closeView}
            className="rounded-xl border border-line px-4 py-2.5 text-sm font-medium"
          >
            Tutup view
          </button>
        </div>
      </section>
    </div>
  );
}

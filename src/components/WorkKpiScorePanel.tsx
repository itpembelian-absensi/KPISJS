"use client";

import { formatScore, kpiGrade } from "@/lib/kpi-grade";
import {
  DELAY_CAUSES,
  DIFFICULTY_LEVELS,
  WORK_KPI_COMPONENTS,
  computeWorkKpi,
  difficultyLabel,
  resolvedDifficultyLevel,
  type WorkKpiJob,
} from "@/lib/work-kpi";

const SIMULATION = [
  { label: "Hasil pekerjaan", weight: 30, a: 95, b: 100 },
  { label: "Kesulitan pekerjaan", weight: 20, a: 100, b: 60 },
  { label: "Ketepatan waktu", weight: 20, a: 70, b: 100 },
  { label: "Produktivitas", weight: 15, a: 90, b: 85 },
  { label: "Kualitas", weight: 15, a: 95, b: 95 },
];

function simulationTotal(side: "a" | "b"): number {
  const sum = SIMULATION.reduce(
    (total, row) => total + row[side] * row.weight,
    0,
  );
  return Math.round((sum / 100) * 100) / 100;
}

export function WorkKpiScorePanel({
  jobs,
  scopeLabel,
}: {
  jobs: WorkKpiJob[];
  scopeLabel: string;
}) {
  const result = computeWorkKpi(jobs);
  const grade = result.overall == null ? null : kpiGrade(result.overall);

  return (
    <div className="rounded-xl border border-brand/20 bg-surface p-4">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0 flex-1">
          <h3 className="font-semibold">Penilaian bobot pekerjaan</h3>
          <p className="mt-1 text-xs text-ink-muted">
            Lima komponen, total 100%. Pekerjaan sulit tidak disamakan dengan
            pekerjaan rutin. Bahasan notulen yang ditautkan ke project masuk
            kategori project. {scopeLabel}
            {result.jobs > 0 ? ` · ${result.jobs} pekerjaan` : ""}
            {result.points > 0
              ? ` · ${result.points.toLocaleString("id-ID")} poin`
              : ""}
          </p>
          {result.unclassified > 0 ? (
            <p className="mt-1 text-xs text-amber-700">
              {result.unclassified} pekerjaan belum punya tingkat kesulitan.
              Sementara dihitung sebagai Menengah sampai dilengkapi.
            </p>
          ) : null}
        </div>
        <div className="shrink-0 text-right">
          <p className="text-sm text-ink-muted">Nilai bobot pekerjaan</p>
          <p className="mt-0.5 text-4xl font-semibold leading-none text-brand">
            {result.overall == null ? "—" : formatScore(result.overall)}
            {grade ? (
              <span className="ml-2 align-middle text-2xl">{grade.letter}</span>
            ) : null}
          </p>
          <p className="mt-1.5 text-sm text-ink-muted">
            Bobot terpakai {result.weightUsed}%
          </p>
        </div>
      </div>

      <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
        {result.components.map((component) => (
          <div
            key={component.id}
            className="rounded-xl border border-line bg-bg-elevated px-3 py-2"
          >
            <p className="text-xs font-semibold">{component.label}</p>
            <p className="text-[11px] text-ink-muted">{component.weightPercent}%</p>
            <p className="mt-1 text-lg font-semibold text-brand">
              {component.score == null ? "—" : formatScore(component.score)}
            </p>
            <p className="mt-1 text-[11px] text-ink-muted">{component.note}</p>
          </div>
        ))}
      </div>

      <div className="mt-3 grid gap-3 lg:grid-cols-2">
        <div className="rounded-xl border border-line p-3">
          <p className="text-sm font-semibold">Faktor kesulitan</p>
          <ul className="mt-2 space-y-1 text-xs text-ink-muted">
            {DIFFICULTY_LEVELS.map((item) => (
              <li key={item.id}>
                {item.label} · {item.factor.toLocaleString("id-ID")} · {item.example}
              </li>
            ))}
          </ul>
          <p className="mt-2 text-[11px] text-ink-muted">
            Poin = faktor × 10. Project dan bahasan notulen yang ditautkan ke
            project memakai bobot terbesar 2,5, yaitu 25 poin. Sepuluh pekerjaan
            sangat mudah bernilai 10 poin.
          </p>
        </div>
        <div className="rounded-xl border border-line p-3">
          <p className="text-sm font-semibold">Perlakuan keterlambatan</p>
          <ul className="mt-2 space-y-1 text-xs text-ink-muted">
            {DELAY_CAUSES.map((item) => (
              <li key={item.id}>
                {item.label}: {item.treatment}
              </li>
            ))}
          </ul>
        </div>
      </div>

      <div className="mt-3 overflow-x-auto rounded-xl border border-line">
        <table className="w-full text-left text-xs">
          <thead className="bg-bg-elevated text-ink-muted">
            <tr>
              <th className="px-3 py-2 font-medium">Contoh simulasi</th>
              <th className="px-3 py-2 font-medium">Bobot</th>
              <th className="px-3 py-2 font-medium">A · proyek besar, telat 5 hari</th>
              <th className="px-3 py-2 font-medium">B · rutin, tepat waktu</th>
            </tr>
          </thead>
          <tbody>
            {SIMULATION.map((row) => (
              <tr key={row.label} className="border-t border-line">
                <td className="px-3 py-1.5">{row.label}</td>
                <td className="px-3 py-1.5">{row.weight}%</td>
                <td className="px-3 py-1.5">{row.a}</td>
                <td className="px-3 py-1.5">{row.b}</td>
              </tr>
            ))}
            <tr className="border-t border-line font-semibold">
              <td className="px-3 py-2">Nilai tertimbang</td>
              <td className="px-3 py-2">100%</td>
              <td className="px-3 py-2">{simulationTotal("a").toLocaleString("id-ID")}</td>
              <td className="px-3 py-2">{simulationTotal("b").toLocaleString("id-ID")}</td>
            </tr>
          </tbody>
        </table>
        <p className="px-3 py-2 text-[11px] text-ink-muted">
          Simulasi, bukan hasil penilaian karyawan. A tetap lebih tinggi karena
          proyeknya lebih sulit, meski terlambat karena perencanaan.
        </p>
      </div>

      {jobs.length > 0 ? (
        <ul className="mt-3 max-h-48 space-y-1 overflow-y-auto text-xs">
          {jobs.slice(0, 40).map((job) => (
            <li key={`${job.kind}-${job.id}`} className="text-ink-muted">
              {job.kind === "meeting" ? "Notulen · " : ""}
              {job.title} ·{" "}
              {job.kind === "meeting" && !job.projectId
                ? "Notulen tanpa project"
                : job.workCategory || "Tanpa kategori"}{" "}
              ·{" "}
              {difficultyLabel(resolvedDifficultyLevel(job))}
            </li>
          ))}
        </ul>
      ) : null}
      <p className="sr-only">
        {WORK_KPI_COMPONENTS.map((item) => item.label).join(", ")}
      </p>
    </div>
  );
}

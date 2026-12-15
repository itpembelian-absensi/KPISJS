"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";

type ScheduleRow = {
  departmentId: string;
  departmentCode: string;
  departmentName: string;
  startTime: string;
  toleranceTime: string;
  endTime: string;
  overtimeAfterMinutes: number;
};

function overtimeAfterMinutesOf(value: number | null | undefined) {
  return Number.isInteger(value) && (value as number) >= 0 ? (value as number) : 60;
}

export function WorkScheduleMaster({
  initial,
}: {
  initial: ScheduleRow[];
}) {
  const router = useRouter();
  const [rows, setRows] = useState(() =>
    initial.map((row) => ({
      ...row,
      overtimeAfterMinutes: overtimeAfterMinutesOf(row.overtimeAfterMinutes),
    })),
  );
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setRows((current) =>
      current.map((row) => ({
        ...row,
        overtimeAfterMinutes: overtimeAfterMinutesOf(row.overtimeAfterMinutes),
      })),
    );
  }, []);

  function update(departmentId: string, patch: Partial<ScheduleRow>) {
    setRows((current) =>
      current.map((row) =>
        row.departmentId === departmentId ? { ...row, ...patch } : row,
      ),
    );
  }

  async function save() {
    setSaving(true);
    setMessage(null);
    setError(null);
    const res = await fetch("/api/master/work-schedules", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        items: rows.map((row) => ({
          departmentId: row.departmentId,
          startTime: row.startTime,
          toleranceTime: row.toleranceTime,
          endTime: row.endTime,
          overtimeAfterMinutes: overtimeAfterMinutesOf(row.overtimeAfterMinutes),
        })),
      }),
    });
    const data = await res.json().catch(() => ({}));
    setSaving(false);
    if (!res.ok) {
      setError(data.error || "Gagal menyimpan jadwal kerja");
      return;
    }
    setMessage("Jadwal tersimpan. Telat, pulang cepat, dan lembur dihitung ulang.");
    router.refresh();
  }

  return (
    <div className="panel overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3">
        <p className="text-sm text-ink-muted">
          Masuk pada batas toleransi masih dihitung tepat waktu. Lembur baru
          dihitung setelah menit ketentuan lewat dari jam pulang. Contoh 60
          menit: pulang 17.00, lembur mulai 18.00.
        </p>
        <button
          type="button"
          onClick={() => void save()}
          disabled={saving}
          className="rounded-xl bg-brand px-4 py-2.5 text-sm font-medium text-white disabled:opacity-60"
        >
          {saving ? "Menyimpan..." : "Simpan jadwal"}
        </button>
      </div>
      {message ? <p className="px-4 pt-3 text-sm text-ok">{message}</p> : null}
      {error ? <p className="px-4 pt-3 text-sm text-danger">{error}</p> : null}
      <div className="overflow-x-auto">
        <table className="w-full min-w-[760px] text-left text-sm">
          <thead>
            <tr className="border-b border-line bg-bg-elevated/70 text-xs text-ink-muted uppercase">
              <th className="px-4 py-2.5 font-medium">Departemen</th>
              <th className="px-4 py-2.5 font-medium">Jam masuk</th>
              <th className="px-4 py-2.5 font-medium">Batas toleransi</th>
              <th className="px-4 py-2.5 font-medium">Jam pulang</th>
              <th className="px-4 py-2.5 font-medium">Lembur setelah (menit)</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.departmentId} className="border-b border-line">
                <td className="px-4 py-3">
                  <p className="font-medium">{row.departmentName}</p>
                  <p className="text-xs text-ink-muted">{row.departmentCode}</p>
                </td>
                <td className="px-4 py-3">
                  <input
                    type="time"
                    value={row.startTime}
                    onChange={(event) =>
                      update(row.departmentId, { startTime: event.target.value })
                    }
                    className="rounded-xl border border-line bg-bg-elevated px-3 py-2"
                  />
                </td>
                <td className="px-4 py-3">
                  <input
                    type="time"
                    value={row.toleranceTime}
                    onChange={(event) =>
                      update(row.departmentId, {
                        toleranceTime: event.target.value,
                      })
                    }
                    className="rounded-xl border border-line bg-bg-elevated px-3 py-2"
                  />
                </td>
                <td className="px-4 py-3">
                  <input
                    type="time"
                    value={row.endTime}
                    onChange={(event) =>
                      update(row.departmentId, { endTime: event.target.value })
                    }
                    className="rounded-xl border border-line bg-bg-elevated px-3 py-2"
                  />
                </td>
                <td className="px-4 py-3">
                  <input
                    type="number"
                    min={0}
                    max={1440}
                    step={1}
                    value={overtimeAfterMinutesOf(row.overtimeAfterMinutes)}
                    onChange={(event) =>
                      update(row.departmentId, {
                        overtimeAfterMinutes: Number(event.target.value),
                      })
                    }
                    className="w-28 rounded-xl border border-line bg-bg-elevated px-3 py-2"
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

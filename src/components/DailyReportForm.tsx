"use client";

import { FormEvent, ReactNode, useState } from "react";
import {
  PIPELINE_STATUS,
  REPORT_AREAS,
  SALES_REGIONS,
  WEEKDAYS,
  emptyDailyReport,
} from "@/lib/daily-report";
import type {
  DailyReportDeal,
  DailyReportDetail,
  DailyReportKind,
  DailyReportVisit,
  StaffMember,
} from "@/lib/types";

const fieldClass =
  "w-full rounded-xl border border-line bg-bg-elevated px-3 py-2 text-sm";

type ReportSheet = "identitas" | "ringkasan" | "detail" | "deal" | "rencana";

function Field({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <label className="block text-sm">
      <span className="text-xs text-ink-muted">{label}</span>
      <div className="mt-1">{children}</div>
    </label>
  );
}

export function DailyReportForm({
  kinds,
  staff,
  initial,
  defaultNama = "",
  saving,
  showCancel,
  onCancel,
  onSubmit,
}: {
  kinds: DailyReportKind[];
  staff: StaffMember[];
  initial: DailyReportDetail | null;
  defaultNama?: string;
  saving: boolean;
  showCancel: boolean;
  onCancel: () => void;
  onSubmit: (detail: DailyReportDetail, assigneeStaffId: string | null) => void;
}) {
  const starting =
    initial && kinds.includes(initial.kind) ? initial.kind : kinds[0];
  const [kind, setKind] = useState<DailyReportKind>(starting);
  const [sheet, setSheet] = useState<ReportSheet>("identitas");
  const [detail, setDetail] = useState<DailyReportDetail>(() =>
    initial && initial.kind === starting
      ? { ...emptyDailyReport(starting), ...initial }
      : { ...emptyDailyReport(starting), nama: defaultNama },
  );

  function switchKind(next: DailyReportKind) {
    setKind(next);
    setSheet("identitas");
    setDetail((prev) => ({
      ...emptyDailyReport(next),
      nama: prev.nama,
      tanggal: prev.tanggal,
    }));
  }

  function patch(partial: Partial<DailyReportDetail>) {
    setDetail((prev) => ({ ...prev, ...partial }));
  }

  function save(e: FormEvent) {
    e.preventDefault();
    const nama = detail.nama.trim().toLowerCase();
    const match =
      staff.find((item) => item.name.trim().toLowerCase() === nama) ??
      staff.find((item) => item.name.toLowerCase().includes(nama) && nama.length > 1);
    onSubmit({ ...detail, kind }, match?.id ?? null);
  }

  const sales = kind === "sales";
  const sheets: Array<{ id: ReportSheet; label: string }> = [
    { id: "identitas", label: "Identitas" },
    { id: "ringkasan", label: "A. Ringkasan" },
    { id: "detail", label: sales ? "B. Kunjungan" : "B. Komunikasi" },
    { id: "deal", label: "C. Deal / PO" },
    { id: "rencana", label: "D. Rencana" },
  ];

  return (
    <form onSubmit={save} className="space-y-4">
      <div>
        <h3 className="font-semibold">
          {sales
            ? "Form laporan harian — sales lapangan"
            : "Form laporan harian — marketing / in-house"}
        </h3>
        <p className="mt-1 text-[11px] text-ink-muted">
          {sales
            ? "Diisi setiap hari. Field yang tidak dipakai boleh dikosongkan."
            : "Telepon dan WhatsApp, tanpa kunjungan fisik. Field yang tidak dipakai boleh dikosongkan."}
        </p>
      </div>
      {kinds.length > 1 ? (
        <div className="flex gap-1 rounded-xl bg-bg-elevated p-1">
          {kinds.map((item) => (
            <button
              key={item}
              type="button"
              onClick={() => switchKind(item)}
              className={`flex-1 rounded-lg px-2 py-1.5 text-xs font-medium ${
                kind === item ? "bg-brand text-white" : "text-ink-muted"
              }`}
            >
              {item === "sales" ? "Sales lapangan" : "Marketing"}
            </button>
          ))}
        </div>
      ) : null}

      <div className="flex flex-wrap gap-1 rounded-xl bg-bg-elevated p-1">
        {sheets.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setSheet(item.id)}
            className={`rounded-lg px-2.5 py-1.5 text-xs font-medium ${
              sheet === item.id ? "bg-brand text-white" : "text-ink-muted"
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {sheet === "identitas" ? (
      <div className="grid gap-2 sm:grid-cols-2">
        <Field label={sales ? "Nama sales" : "Nama staff"}>
          <input
            list="daily-report-staff"
            value={detail.nama}
            onChange={(e) => patch({ nama: e.target.value })}
            className={fieldClass}
          />
          <datalist id="daily-report-staff">
            {staff.map((item) => (
              <option key={item.id} value={item.name} />
            ))}
          </datalist>
        </Field>
        <Field label="Tanggal">
          <input
            type="date"
            value={detail.tanggal}
            onChange={(e) => patch({ tanggal: e.target.value })}
            className={fieldClass}
          />
        </Field>
        {sales ? (
          <>
            <Field label="Area hari ini">
              <input
                value={detail.areaHariIni}
                onChange={(e) => patch({ areaHariIni: e.target.value })}
                className={fieldClass}
              />
            </Field>
            <Field label="Hari ke-">
              <select
                value={detail.hariKe}
                onChange={(e) => patch({ hariKe: e.target.value })}
                className={fieldClass}
              >
                <option value="">Senin sampai Sabtu</option>
                {WEEKDAYS.map((day) => (
                  <option key={day} value={day}>
                    {day}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Wilayah penugasan (bulanan)">
              <select
                value={detail.wilayah}
                onChange={(e) => patch({ wilayah: e.target.value })}
                className={fieldClass}
              >
                <option value="">Pilih wilayah</option>
                {SALES_REGIONS.map((region) => (
                  <option key={region} value={region}>
                    {region}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Kota">
              <input
                value={detail.kota}
                onChange={(e) => patch({ kota: e.target.value })}
                className={fieldClass}
              />
            </Field>
          </>
        ) : (
          <>
            <Field label="Channel utama">
              <select
                value={detail.channelUtama}
                onChange={(e) => patch({ channelUtama: e.target.value })}
                className={fieldClass}
              >
                <option value="">WhatsApp / Telepon</option>
                <option value="WhatsApp">WhatsApp</option>
                <option value="Telepon">Telepon</option>
                <option value="WhatsApp / Telepon">WhatsApp / Telepon</option>
              </select>
            </Field>
            <Field label="Hari">
              <select
                value={detail.hari}
                onChange={(e) => patch({ hari: e.target.value })}
                className={fieldClass}
              >
                <option value="">Pilih hari</option>
                {WEEKDAYS.map((day) => (
                  <option key={day} value={day}>
                    {day}
                  </option>
                ))}
              </select>
            </Field>
          </>
        )}
      </div>
      ) : null}

      {sheet === "ringkasan" ? (
      <section className="space-y-2">
        <h4 className="text-sm font-semibold">A. Ringkasan aktivitas hari ini</h4>
        {sales ? (
          <div className="grid gap-2 sm:grid-cols-2">
            <Field label="Jumlah customer dikunjungi (target 8)">
              <input value={detail.visitAktual} onChange={(e) => patch({ visitAktual: e.target.value })} className={fieldClass} inputMode="numeric" />
            </Field>
            <Field label="Jumlah follow-up WhatsApp/telepon (target 10)">
              <input value={detail.followUpAktual} onChange={(e) => patch({ followUpAktual: e.target.value })} className={fieldClass} inputMode="numeric" />
            </Field>
            <Field label="Quotation resmi dikirim (target 5)">
              <input value={detail.quotationAktual} onChange={(e) => patch({ quotationAktual: e.target.value })} className={fieldClass} inputMode="numeric" />
            </Field>
            <Field label="Customer baru Jabodetabek (target 1)">
              <input value={detail.newJabodetabekAktual} onChange={(e) => patch({ newJabodetabekAktual: e.target.value })} className={fieldClass} inputMode="numeric" />
            </Field>
            <Field label="Nama customer baru Jabodetabek">
              <input value={detail.newJabodetabekName} onChange={(e) => patch({ newJabodetabekName: e.target.value })} className={fieldClass} />
            </Field>
            <Field label="Customer baru luar kota (target 1)">
              <input value={detail.newLuarKotaAktual} onChange={(e) => patch({ newLuarKotaAktual: e.target.value })} className={fieldClass} inputMode="numeric" />
            </Field>
            <Field label="Nama customer baru luar kota">
              <input value={detail.newLuarKotaName} onChange={(e) => patch({ newLuarKotaName: e.target.value })} className={`${fieldClass} sm:col-span-2`} />
            </Field>
          </div>
        ) : (
          <div className="grid gap-2 sm:grid-cols-2">
            <Field label="Total kontak chat/telepon (target 25)">
              <input value={detail.contactAktual} onChange={(e) => patch({ contactAktual: e.target.value })} className={fieldClass} inputMode="numeric" />
            </Field>
            <Field label="Lead baru Jabodetabek (target 3)">
              <input value={detail.leadJabodetabekAktual} onChange={(e) => patch({ leadJabodetabekAktual: e.target.value })} className={fieldClass} inputMode="numeric" />
            </Field>
            <Field label="Lead baru luar kota (target 3)">
              <input value={detail.leadLuarKotaAktual} onChange={(e) => patch({ leadLuarKotaAktual: e.target.value })} className={fieldClass} inputMode="numeric" />
            </Field>
          </div>
        )}
      </section>
      ) : null}

      {sheet === "detail" ? (
        sales ? (
          <VisitList
            rows={detail.visits}
            onChange={(visits) => patch({ visits })}
          />
        ) : (
          <ContactList
            rows={detail.contacts}
            onChange={(contacts) => patch({ contacts })}
          />
        )
      ) : null}

      {sheet === "deal" ? (
      <>
      <DealList rows={detail.deals} onChange={(deals) => patch({ deals })} />

      <div className="grid gap-2 sm:grid-cols-2">
        <Field label="Total omset hari ini">
          <input value={detail.omsetTotal} onChange={(e) => patch({ omsetTotal: e.target.value })} className={fieldClass} />
        </Field>
        <Field label="Target omset hari ini">
          <input value={detail.omsetTarget} onChange={(e) => patch({ omsetTarget: e.target.value })} className={fieldClass} />
        </Field>
        <Field label="Kekurangan omset">
          <input value={detail.omsetKurangHari} onChange={(e) => patch({ omsetKurangHari: e.target.value })} className={fieldClass} />
        </Field>
        <Field label="Kekurangan omset / bulan">
          <input value={detail.omsetKurangBulan} onChange={(e) => patch({ omsetKurangBulan: e.target.value })} className={fieldClass} />
        </Field>
      </div>
      </>
      ) : null}

      {sheet === "rencana" ? (
      <section className="space-y-2">
        <h4 className="text-sm font-semibold">D. Rencana besok</h4>
        {sales
          ? detail.plans.map((plan, index) => (
              <div key={`${plan.time}-${index}`} className="grid gap-2 rounded-xl border border-line p-2 sm:grid-cols-[5rem_1fr_1fr]">
                <Field label="Jam">
                  <input value={plan.time} onChange={(e) => {
                    const plans = detail.plans.slice();
                    plans[index] = { ...plan, time: e.target.value };
                    patch({ plans });
                  }} className={fieldClass} />
                </Field>
                <Field label="Area / customer">
                  <input value={plan.place} onChange={(e) => {
                    const plans = detail.plans.slice();
                    plans[index] = { ...plan, place: e.target.value };
                    patch({ plans });
                  }} className={fieldClass} />
                </Field>
                <Field label="Tujuan kunjungan">
                  <input value={plan.purpose} onChange={(e) => {
                    const plans = detail.plans.slice();
                    plans[index] = { ...plan, purpose: e.target.value };
                    patch({ plans });
                  }} className={fieldClass} />
                </Field>
              </div>
            ))
          : (
            <>
              <p className="text-xs text-ink-muted">Follow-up customer existing</p>
              {detail.followUps.map((item, index) => (
                <div key={index} className="grid gap-2 sm:grid-cols-2">
                  <Field label="Prioritas follow-up">
                    <input value={item.priority} onChange={(e) => {
                      const followUps = detail.followUps.slice();
                      followUps[index] = { ...item, priority: e.target.value };
                      patch({ followUps });
                    }} className={fieldClass} />
                  </Field>
                  <Field label="Alasan / target">
                    <input value={item.reason} onChange={(e) => {
                      const followUps = detail.followUps.slice();
                      followUps[index] = { ...item, reason: e.target.value };
                      patch({ followUps });
                    }} className={fieldClass} />
                  </Field>
                </div>
              ))}
              <button
                type="button"
                onClick={() =>
                  patch({ followUps: [...detail.followUps, { priority: "", reason: "" }] })
                }
                className="text-xs font-medium text-brand"
              >
                Tambah baris follow-up
              </button>
              <p className="pt-1 text-xs text-ink-muted">Prospek baru yang akan dihubungi</p>
              {detail.prospects.map((item, index) => (
                <div key={index} className="grid gap-2 sm:grid-cols-3">
                  <Field label="Nama prospek baru">
                    <input value={item.name} onChange={(e) => {
                      const prospects = detail.prospects.slice();
                      prospects[index] = { ...item, name: e.target.value };
                      patch({ prospects });
                    }} className={fieldClass} />
                  </Field>
                  <Field label="Sumber">
                    <input value={item.source} onChange={(e) => {
                      const prospects = detail.prospects.slice();
                      prospects[index] = { ...item, source: e.target.value };
                      patch({ prospects });
                    }} className={fieldClass} placeholder="referral / web / pameran" />
                  </Field>
                  <Field label="Rencana pendekatan">
                    <input value={item.plan} onChange={(e) => {
                      const prospects = detail.prospects.slice();
                      prospects[index] = { ...item, plan: e.target.value };
                      patch({ prospects });
                    }} className={fieldClass} />
                  </Field>
                </div>
              ))}
              <button
                type="button"
                onClick={() =>
                  patch({
                    prospects: [...detail.prospects, { name: "", source: "", plan: "" }],
                  })
                }
                className="text-xs font-medium text-brand"
              >
                Tambah baris prospek
              </button>
            </>
          )}
      </section>
      ) : null}

      <p className="text-[11px] text-ink-muted">
        Penilaian KPI harian dihitung otomatis oleh sistem, tidak diisi di form ini.
      </p>
      <div className="flex flex-wrap gap-2">
        <button
          type="submit"
          disabled={saving}
          className="rounded-xl bg-brand px-4 py-2 text-sm font-medium text-white disabled:opacity-60"
        >
          {saving ? "Menyimpan..." : showCancel ? "Simpan perubahan" : "Simpan laporan"}
        </button>
        {showCancel ? (
          <button type="button" onClick={onCancel} className="rounded-xl border border-line px-4 py-2 text-sm">
            Batal
          </button>
        ) : null}
      </div>
    </form>
  );
}

function AreaSelect({
  value,
  onChange,
}: {
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <select value={value} onChange={(e) => onChange(e.target.value)} className={fieldClass}>
      <option value="">Area</option>
      {REPORT_AREAS.map(([code, label]) => (
        <option key={code} value={code}>
          {code} — {label}
        </option>
      ))}
    </select>
  );
}

function StatusSelect({
  value,
  onChange,
}: {
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <select value={value} onChange={(e) => onChange(e.target.value)} className={fieldClass}>
      <option value="">Status saat ini</option>
      {PIPELINE_STATUS.map(([code, label]) => (
        <option key={code} value={code}>
          {label}
        </option>
      ))}
    </select>
  );
}

function VisitList({
  rows,
  onChange,
}: {
  rows: DailyReportVisit[];
  onChange: (rows: DailyReportVisit[]) => void;
}) {
  function update(index: number, partial: Partial<DailyReportVisit>) {
    const next = rows.slice();
    next[index] = { ...rows[index], ...partial };
    onChange(next);
  }
  return (
    <section className="space-y-2">
      <h4 className="text-sm font-semibold">B. Detail kunjungan</h4>
      <p className="text-[11px] text-ink-muted">Satu baris untuk satu customer. Kosongkan jika tidak ada.</p>
      {rows.map((row, index) => (
        <div key={index} className="space-y-2 rounded-xl border border-line p-2">
          <Field label="Nama customer">
            <input value={row.customer} onChange={(e) => update(index, { customer: e.target.value })} className={fieldClass} />
          </Field>
          <div className="grid gap-2 sm:grid-cols-3">
            <Field label="Area"><AreaSelect value={row.area} onChange={(area) => update(index, { area })} /></Field>
            <Field label="Jenis">
              <input value={row.jenis} onChange={(e) => update(index, { jenis: e.target.value })} className={fieldClass} />
            </Field>
            <Field label="Kunjungan ke-">
              <input value={row.visitNo} onChange={(e) => update(index, { visitNo: e.target.value })} className={fieldClass} />
            </Field>
          </div>
          <Field label="Status saat ini"><StatusSelect value={row.status} onChange={(status) => update(index, { status })} /></Field>
          <Field label="Hasil / respon customer">
            <input value={row.result} onChange={(e) => update(index, { result: e.target.value })} className={fieldClass} />
          </Field>
          <Field label="Next action + tanggal follow-up">
            <input value={row.next} onChange={(e) => update(index, { next: e.target.value })} className={fieldClass} />
          </Field>
        </div>
      ))}
      <button
        type="button"
        onClick={() =>
          onChange([...rows, { customer: "", area: "", jenis: "Visit", visitNo: "", status: "", result: "", next: "" }])
        }
        className="text-xs font-medium text-brand"
      >
        Tambah baris kunjungan
      </button>
    </section>
  );
}

function ContactList({
  rows,
  onChange,
}: {
  rows: DailyReportDetail["contacts"];
  onChange: (rows: DailyReportDetail["contacts"]) => void;
}) {
  function update(index: number, partial: Partial<DailyReportDetail["contacts"][number]>) {
    const next = rows.slice();
    next[index] = { ...rows[index], ...partial };
    onChange(next);
  }
  return (
    <section className="space-y-2">
      <h4 className="text-sm font-semibold">B. Detail komunikasi</h4>
      <p className="text-[11px] text-ink-muted">Satu baris untuk satu customer, chat baru maupun follow-up.</p>
      {rows.map((row, index) => (
        <div key={index} className="space-y-2 rounded-xl border border-line p-2">
          <Field label="Nama customer">
            <input value={row.customer} onChange={(e) => update(index, { customer: e.target.value })} className={fieldClass} />
          </Field>
          <div className="grid gap-2 sm:grid-cols-2">
            <Field label="Area"><AreaSelect value={row.area} onChange={(area) => update(index, { area })} /></Field>
            <Field label="Channel">
              <input value={row.channel} onChange={(e) => update(index, { channel: e.target.value })} className={fieldClass} />
            </Field>
          </div>
          <Field label="Status saat ini"><StatusSelect value={row.status} onChange={(status) => update(index, { status })} /></Field>
          <Field label="Hasil / respon customer">
            <input value={row.result} onChange={(e) => update(index, { result: e.target.value })} className={fieldClass} />
          </Field>
          <Field label="Next action + tanggal follow-up">
            <input value={row.next} onChange={(e) => update(index, { next: e.target.value })} className={fieldClass} />
          </Field>
        </div>
      ))}
      <button
        type="button"
        onClick={() =>
          onChange([...rows, { customer: "", area: "", channel: "WA/Tlp", status: "", result: "", next: "" }])
        }
        className="text-xs font-medium text-brand"
      >
        Tambah baris komunikasi
      </button>
    </section>
  );
}

function DealList({
  rows,
  onChange,
}: {
  rows: DailyReportDeal[];
  onChange: (rows: DailyReportDeal[]) => void;
}) {
  function update(index: number, partial: Partial<DailyReportDeal>) {
    const next = rows.slice();
    next[index] = { ...rows[index], ...partial };
    onChange(next);
  }
  return (
    <section className="space-y-2">
      <h4 className="text-sm font-semibold">C. Deal / PO yang didapat</h4>
      <p className="text-[11px] text-ink-muted">Kosongkan jika tidak ada transaksi hari ini.</p>
      {rows.map((row, index) => (
        <div key={index} className="grid gap-2 rounded-xl border border-line p-2 sm:grid-cols-2">
          <Field label="Nama customer">
            <input value={row.customer} onChange={(e) => update(index, { customer: e.target.value })} className={fieldClass} />
          </Field>
          <Field label="Area"><AreaSelect value={row.area} onChange={(area) => update(index, { area })} /></Field>
          <Field label="Produk terjual">
            <input value={row.product} onChange={(e) => update(index, { product: e.target.value })} className={fieldClass} />
          </Field>
          <Field label="Qty">
            <input value={row.qty} onChange={(e) => update(index, { qty: e.target.value })} className={fieldClass} />
          </Field>
          <Field label="Omset (Rp)">
            <input value={row.omset} onChange={(e) => update(index, { omset: e.target.value })} className={fieldClass} />
          </Field>
        </div>
      ))}
      <button
        type="button"
        onClick={() => onChange([...rows, { customer: "", area: "", product: "", qty: "", omset: "" }])}
        className="text-xs font-medium text-brand"
      >
        Tambah baris deal
      </button>
    </section>
  );
}

import { randomUUID } from "crypto";
import fs from "fs";
import os from "os";
import path from "path";
import { NextRequest, NextResponse } from "next/server";
import { canAccessMenu, SESSION_COOKIE } from "@/lib/auth";
import { ocrImage } from "@/lib/fleet-ocr";
import {
  filterFleetReports,
  rowsForExport,
  type FleetFilter,
} from "@/lib/fleet-filter";
import { fleetPdf } from "@/lib/fleet-rekap-pdf";
import {
  addFleetReports,
  fleetWorkbook,
  listFleetReports,
  looksLikeReport,
  parseReports,
  reportHasContent,
} from "@/lib/fleet-rekap";
import { getUserBySessionToken } from "@/lib/store";

export const runtime = "nodejs";

const IMAGE_EXT = new Set([
  ".jpg",
  ".jpeg",
  ".png",
  ".bmp",
  ".tif",
  ".tiff",
  ".webp",
  ".gif",
]);
const TEXT_EXT = new Set([".txt", ".csv", ".md"]);

function fleetFilterFrom(req: NextRequest): FleetFilter {
  const read = (key: string) => req.nextUrl.searchParams.get(key) || "";
  return {
    dari: read("dari"),
    sampai: read("sampai"),
    nopol: read("nopol"),
    sopir: read("sopir"),
    urut: read("urut"),
    isi: read("isi") === "sisa" ? "sisa" : "penuh",
  };
}

function requireFleet(req: NextRequest) {
  const user = getUserBySessionToken(req.cookies.get(SESSION_COOKIE)?.value);
  if (!user) {
    return { error: NextResponse.json({ error: "Unauthorized" }, { status: 401 }) };
  }
  if (!canAccessMenu(user, "/kpi/rekapan")) {
    return { error: NextResponse.json({ error: "Forbidden" }, { status: 403 }) };
  }
  return { user };
}

export async function GET(req: NextRequest) {
  const gate = requireFleet(req);
  if ("error" in gate && gate.error) return gate.error;
  const snapshot = listFleetReports();
  const format = req.nextUrl.searchParams.get("format");
  if (format === "xlsx" || format === "pdf") {
    const filter = fleetFilterFrom(req);
    const rows = rowsForExport(filterFleetReports(snapshot.rows, filter), filter.isi ?? "penuh");
    const suffix = filter.isi === "sisa" ? "-belum" : "";
    if (format === "pdf") {
      const buffer = await fleetPdf(rows, filter);
      return new NextResponse(new Uint8Array(buffer), {
        headers: {
          "Content-Type": "application/pdf",
          "Content-Disposition": `attachment; filename="rekapan${suffix}.pdf"`,
        },
      });
    }
    const buffer = await fleetWorkbook(rows);
    return new NextResponse(new Uint8Array(buffer), {
      headers: {
        "Content-Type":
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="rekapan${suffix}.xlsx"`,
      },
    });
  }
  return NextResponse.json(snapshot);
}

export async function POST(req: NextRequest) {
  const gate = requireFleet(req);
  if ("error" in gate && gate.error) return gate.error;

  const form = await req.formData();
  const pesan = String(form.get("pesan") || "");
  const files = form
    .getAll("files")
    .filter((item): item is File => item instanceof File && item.size > 0);

  if (!files.length && !looksLikeReport(pesan)) {
    return NextResponse.json(
      { error: "Tempel gambar laporan, atau tempel teks laporannya di kotak tulis." },
      { status: 400 },
    );
  }

  const warnings: string[] = [];
  const drafts = looksLikeReport(pesan)
    ? parseReports(pesan, "Teks yang ditempel")
    : [];

  for (const file of files) {
    const original = file.name || "lampiran";
    const ext = path.extname(original).toLowerCase();
    const temp = path.join(
      os.tmpdir(),
      `rekapan-${randomUUID()}${IMAGE_EXT.has(ext) || TEXT_EXT.has(ext) ? ext : ".bin"}`,
    );
    try {
      await fs.promises.writeFile(temp, Buffer.from(await file.arrayBuffer()));
      if (TEXT_EXT.has(ext)) {
        const text = await fs.promises.readFile(temp, "utf8");
        drafts.push(...parseReports(text, original));
        continue;
      }
      if (!IMAGE_EXT.has(ext) && !file.type.startsWith("image/")) {
        warnings.push(`${original} dilewati. Gunakan gambar atau teks.`);
        continue;
      }
      const text = await ocrImage(temp);
      if (!text) {
        warnings.push(`${original} tidak terbaca.`);
        continue;
      }
      const parsed = parseReports(text, original);
      if (!parsed.length) warnings.push(`${original} tidak berisi laporan.`);
      drafts.push(...parsed);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Gagal membaca file.";
      warnings.push(`${original}: ${message}`);
    } finally {
      await fs.promises.unlink(temp).catch(() => undefined);
    }
  }

  const ready = drafts.filter(reportHasContent);
  if (!ready.length) {
    return NextResponse.json(
      {
        error:
          warnings.join(" ") ||
          (looksLikeReport(pesan)
            ? "Isi dulu tanggal, no pol, sopir, kendala, atau jadwal di template."
            : "Tidak ada laporan yang bisa ditambahkan."),
      },
      { status: 400 },
    );
  }

  const { added, skipped } = addFleetReports(ready, gate.user.name);
  if (!added) {
    return NextResponse.json(
      { error: "Laporan yang sama sudah ada di rekapan." },
      { status: 400 },
    );
  }
  const skipNote = skipped ? ` ${skipped} laporan sama tidak ditulis ulang.` : "";
  const warnNote = warnings.length ? ` ${warnings.join(" ")}` : "";
  return NextResponse.json({
    ok: true,
    added,
    skipped,
    message: `${added} laporan masuk ke rekapan.${skipNote}${warnNote}`,
    snapshot: listFleetReports(),
  });
}

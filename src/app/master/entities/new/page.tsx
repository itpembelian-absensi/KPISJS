import { EntityForm } from "@/components/master/EntityForm";
import { listEntities } from "@/lib/entity-ops";
import { requireMasterAccess } from "@/lib/session";

export const dynamic = "force-dynamic";

export default async function NewEntityPage() {
  await requireMasterAccess();
  const entities = listEntities();
  const nextOrder =
    entities.reduce((max, item) => Math.max(max, item.sortOrder), 0) + 1;

  return (
    <div className="space-y-5">
      <div>
        <p
          className="text-sm text-brand"
          style={{ fontFamily: "var(--font-accent), serif" }}
        >
          Master data
        </p>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight sm:text-3xl">
          Tambah entity
        </h1>
        <p className="mt-2 text-sm text-ink-muted">
          Nama company ini akan muncul di pilihan Company pada form kegiatan.
        </p>
      </div>
      <EntityForm nextOrder={nextOrder} />
    </div>
  );
}

import { EntityMaster } from "@/components/master/EntityMaster";
import { listEntitiesWithUsage } from "@/lib/entity-ops";
import { requireMasterAccess } from "@/lib/session";

export const dynamic = "force-dynamic";

export default async function EntitiesPage() {
  await requireMasterAccess();
  const entities = listEntitiesWithUsage();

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
          Master Entity
        </h1>
        <p className="mt-2 text-sm text-ink-muted">
          Daftar company yang bisa dipilih pada form kegiatan. Entity yang
          sudah dipakai tidak bisa dihapus.
        </p>
      </div>
      <EntityMaster initial={entities} />
    </div>
  );
}

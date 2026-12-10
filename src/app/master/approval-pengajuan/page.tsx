import { ApprovalChainMaster } from "@/components/master/ApprovalChainMaster";
import { canAccessMenu } from "@/lib/auth";
import {
  listApprovalChain,
  listApprovalChainUsers,
  listPengajuanApprovers,
} from "@/lib/pengajuan-approval";
import { requireUser } from "@/lib/session";
import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

export default async function ApprovalPengajuanPage() {
  const user = await requireUser();
  if (user.role !== "admin" || !canAccessMenu(user, "/master/approval-pengajuan")) {
    redirect("/");
  }

  return (
    <div className="space-y-5">
      <div>
        <p
          className="text-sm text-brand"
          style={{ fontFamily: "var(--font-accent), serif" }}
        >
          Setting
        </p>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight sm:text-3xl">
          Approval Pengajuan
        </h1>
        <p className="mt-2 max-w-2xl text-sm text-ink-muted">
          Admin memilih siapa yang boleh menyetujui. Pilihan itu berlaku untuk
          semua menu pengajuan, termasuk data yang sudah ada. Rantai bertingkat
          di bawah dipakai hanya untuk pengajuan yang dibuat setelah rantai disimpan.
        </p>
      </div>
      <ApprovalChainMaster
        initialLevels={listApprovalChain()}
        initialApproverIds={listPengajuanApprovers().map((person) => person.userId)}
        users={listApprovalChainUsers()}
      />
    </div>
  );
}

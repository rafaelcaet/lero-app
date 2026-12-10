import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { AdminPanel } from "@/components/admin/AdminPanel";
import { ArrowLeftIcon, ShieldIcon } from "@/components/icons";
import { getEarning, listAdminActions, listUsers } from "@/lib/admin/data";
import { getSession } from "@/lib/auth/session";
import logo from "../../../public/lero-logo.png";

export const metadata: Metadata = { title: "Admin · Lero" };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

/** Área de admin: só para contas com papel admin (as demais recebem 404). */
export default function AdminPage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <div className="h-dvh overflow-y-auto bg-carbon text-grape-100">
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 pb-10 pt-4 sm:px-6 sm:pt-6">
        <header className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <Image src={logo} alt="Lero" preload className="h-7 w-auto sm:h-8" />
            <span className="flex items-center gap-1.5 rounded-full border border-aqua-500/40 bg-aqua-950/80 px-3 py-1 font-display text-sm font-semibold uppercase tracking-wide text-aqua-200">
              <ShieldIcon size={15} className="text-aqua-300" /> Admin
            </span>
          </div>
          <Link
            href="/"
            className="flex items-center gap-1.5 rounded-full border border-grape-700 bg-grape-900 px-3.5 py-2 text-sm font-semibold text-grape-100 transition-colors hover:border-aqua-500/40 hover:bg-grape-800"
          >
            <ArrowLeftIcon size={16} /> <span className="hidden sm:inline">Voltar ao</span> escritório
          </Link>
        </header>
        <Suspense fallback={<Loading />}>
          <AdminContent searchParams={searchParams} />
        </Suspense>
      </div>
    </div>
  );
}

async function AdminContent({ searchParams }: { searchParams: SearchParams }) {
  const session = await getSession();
  if (!session) redirect("/sair");
  if (session.role !== "admin") notFound();

  const { q } = await searchParams;
  const query = typeof q === "string" ? q.slice(0, 100) : "";
  const [earning, users, actions] = await Promise.all([getEarning(), listUsers(query), listAdminActions()]);
  return <AdminPanel selfId={session.userId} earning={earning} users={users} query={query} actions={actions} />;
}

function Loading() {
  return (
    <div className="py-24 text-center font-display text-sm uppercase tracking-widest text-grape-400" role="status">
      Carregando…
    </div>
  );
}

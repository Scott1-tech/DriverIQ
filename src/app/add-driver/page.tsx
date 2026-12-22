import Link from "next/link";
import { COMPANIES } from "@/domain/types";
import { can } from "@/domain/access";
import { currentUser } from "@/data/session";
import { AddDriverForm } from "./Form";

export default async function AddDriver() {
  const { user, live } = await currentUser();
  const companies = COMPANIES.filter((c) => can.logCoaching(user, c));
  return (
    <div className="fade mx-auto max-w-xl space-y-5">
      <div className="flex items-center justify-between gap-3"><h1 className="text-2xl font-bold">Add driver</h1><Link href="/add-driver/upload" className="btn btn-ghost">Upload a list</Link></div>
      {!live && <div className="rounded-xl bg-amber-50 px-4 py-2 text-sm text-[var(--watch-text)]">Sample data: this form can&apos;t save here.</div>}
      {companies.length ? <AddDriverForm companies={companies} /> : <div className="card p-10 text-center text-slate-500">Only an admin or safety manager adds drivers</div>}
    </div>
  );
}

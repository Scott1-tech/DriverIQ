import Link from "next/link";
import { COMPANIES } from "@/domain/types";
import { can } from "@/domain/access";
import { currentUser } from "@/data/session";
import { UploadForm } from "./UploadForm";

export const maxDuration = 300;

export default async function UploadDrivers() {
  const { user, live } = await currentUser();
  const companies = COMPANIES.filter((c) => can.logCoaching(user, c));
  return (
    <div className="fade mx-auto max-w-4xl space-y-5">
      <Link href="/drivers" className="text-sm text-slate-600">← Drivers</Link>
      <h1 className="text-2xl font-bold">Upload driver list</h1>
      {!live && <div className="rounded-xl bg-amber-50 px-4 py-2 text-sm text-[var(--watch-text)]">Sample data: you can check a file here, but not save it.</div>}
      {companies.length ? <UploadForm companies={companies} /> : <div className="card p-10 text-center text-slate-500">Only an admin or safety manager adds drivers</div>}
    </div>
  );
}

"use client";
import Link from "next/link";
import { startTransition, useActionState } from "react";
import { addDriver, type AddDriverResult } from "../actions";

const STATES = "AL AK AZ AR CA CO CT DE DC FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY".split(" ");

export function AddDriverForm({ companies }: { companies: string[] }) {
  const [r, action, busy] = useActionState<AddDriverResult, FormData>(addDriver, {});
  if (r.id) return (
    <div className="card space-y-3 p-6 text-center">
      <div className="text-4xl text-[var(--good)]">✓</div><div className="font-semibold">{r.name} added</div>
      <div className="text-xs text-slate-500">Score appears after 30 days or 10 loads</div>
      <div className="flex justify-center gap-2"><Link href={`/drivers/${r.id}`} className="btn">Open driver</Link><a href="/add-driver" className="btn btn-ghost">Add another</a></div>
    </div>
  );
  const F = ({ label, name, ...p }: { label: string; name: string } & React.InputHTMLAttributes<HTMLInputElement>) => <label className="block text-sm font-medium">{label}<input name={name} className="input mt-1" {...p} /></label>;
  return (
    // onSubmit (not action=) keeps what was typed when the server answers with an error
    <form className="card space-y-4 p-5" onSubmit={(e) => { e.preventDefault(); const fd = new FormData(e.currentTarget); startTransition(() => action(fd)); }}>
      {r.error && <div role="alert" className="rounded-lg bg-red-50 p-2 text-sm text-[var(--act)]">{r.error}</div>}
      {F({ label: "Full name", name: "name", required: true, minLength: 3 })}
      <div className="grid grid-cols-2 gap-3">
        <label className="block text-sm font-medium">Company<select name="companyId" className="input mt-1">{companies.map((c) => <option key={c}>{c}</option>)}</select></label>
        {F({ label: "Hire date", name: "hireDate", type: "date", required: true })}
        {F({ label: "CDL number", name: "cdl", required: true, minLength: 5, autoComplete: "off" })}
        <label className="block text-sm font-medium">CDL state<select name="cdlState" defaultValue="TX" className="input mt-1">{STATES.map((s) => <option key={s}>{s}</option>)}</select></label>
        {F({ label: "Truck number", name: "truck", required: true })}
        {F({ label: "In this truck since", name: "truckSince", type: "date", required: true })}
        {F({ label: "CDL expires", name: "cdlExpires", type: "date" })}
        {F({ label: "Medical card expires", name: "medExpires", type: "date" })}
      </div>
      <div className="text-xs text-slate-500">Only the last 4 digits of the CDL are kept.</div>
      <button className="btn w-full" disabled={busy}>{busy ? "Saving…" : "Add driver"}</button>
    </form>
  );
}

"use client";
import Link from "next/link";
import { startTransition, useActionState, useRef, useState } from "react";
import { uploadRoster, type RosterResult } from "../../actions";

const PILL = { new: "bg-green-50 text-[var(--good)]", update: "bg-sky-50 text-sky-700", same: "bg-slate-100 text-slate-600" };
const WORD = { new: "New", update: "Update", same: "No change" };
const drivers = (n: number) => `${n} driver${n === 1 ? "" : "s"}`;

export function UploadForm({ companies }: { companies: string[] }) {
  const form = useRef<HTMLFormElement>(null);
  const [r, run, busy] = useActionState<RosterResult, FormData>(uploadRoster, {});
  const [stale, setStale] = useState(false); // file or company changed since the last check
  const send = (step: "check" | "save") => {
    if (!form.current?.reportValidity()) return;
    const fd = new FormData(form.current); fd.set("step", step);
    setStale(false); startTransition(() => run(fd));
  };
  const c = r.counts;
  const show = c && !stale;
  if (r.saved && c && !stale) return (
    <div className="card space-y-3 p-6 text-center">
      <div className="text-4xl text-[var(--good)]">✓</div>
      <div className="font-semibold">{drivers(c.new)} added · {c.update} updated · {c.same} unchanged</div>
      {!!r.problems?.length && <div className="text-sm text-[var(--watch-text)]">{r.problems.length} skipped. Fix those lines and upload the file again.</div>}
      {!!r.problems?.length && <Problems list={r.problems} />}
      <div className="flex justify-center gap-2"><Link href="/drivers" className="btn">Open drivers</Link><a href="/add-driver/upload" className="btn btn-ghost">Upload another</a></div>
    </div>
  );
  return (
    <>
      <form ref={form} className="card space-y-4 p-5" onSubmit={(e) => { e.preventDefault(); send("check"); }} onChange={() => setStale(true)}>
        <label className="block text-sm font-medium">Excel (.xlsx) or CSV file<input name="file" type="file" required accept=".xlsx,.csv" className="input mt-1" /></label>
        <label className="block text-sm font-medium">Company, if the file has no Company column
          <select name="company" className="input mt-1" defaultValue={companies.length === 1 ? companies[0] : ""}><option value="">The file has it</option>{companies.map((x) => <option key={x}>{x}</option>)}</select>
        </label>
        <div className="text-sm text-slate-600"><b>Needed:</b> Name, Hire date. <b>Best to have:</b> CDL number and state, Truck, Truck since, CDL and medical card expiry, Loads and Miles for 12 months. <a href="/driver-list-template.csv" download className="font-semibold text-sky-700">Download template</a></div>
        {r.error && !stale && <div role="alert" className="rounded-lg bg-red-50 p-2 text-sm text-[var(--act)]">{r.error}</div>}
        <button className={`btn w-full ${show ? "btn-ghost" : ""}`} disabled={busy}>{busy ? "Working…" : show ? "Check again" : "Check file"}</button>
        {!show && <div className="text-xs text-slate-600">Nothing is saved until you confirm.</div>}
      </form>
      {show && (
        <div className="card space-y-4 p-5">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {([["New", c.new], ["Update", c.update], ["No change", c.same], ["Skipped", r.problems?.length ?? 0]] as const).map(([l, n]) => <div key={l}><div className={`num text-3xl font-extrabold ${l === "Skipped" && n ? "text-[var(--act)]" : ""}`}>{n}</div><div className="text-sm text-slate-600">{l}</div></div>)}
          </div>
          <div className="text-xs text-slate-600">Columns used: {r.used?.join(", ")}{!!r.ignored?.length && <> · Not used: {r.ignored.join(", ")}</>}</div>
          {!!r.problems?.length && <Problems list={r.problems} />}
          <div className="overflow-x-auto"><table className="t"><thead><tr><th>Line</th><th>Driver</th><th>Truck</th><th>CDL</th><th>Hired</th><th /></tr></thead><tbody>
            {r.preview?.map((x) => <tr key={x.line}><td className="num text-slate-600">{x.line}</td><td><b>{x.name}</b><div className="text-xs text-slate-600">{x.company}{x.note && ` · ${x.note}`}</div></td><td className="num">{x.truck ?? "–"}</td><td className="num">{x.cdl ?? "–"}</td><td className="num">{x.hired}</td><td><span className={`pill ${PILL[x.status]}`}>{WORD[x.status]}</span></td></tr>)}
          </tbody></table></div>
          {c.new + c.update + c.same > (r.preview?.length ?? 0) && <div className="text-xs text-slate-600">Showing the first {r.preview?.length}</div>}
          <button type="button" className="btn w-full" disabled={busy || c.new + c.update === 0} onClick={() => send("save")}>{busy ? "Saving…" : c.new + c.update === 0 ? "Nothing to save" : `Save ${drivers(c.new + c.update)}`}</button>
        </div>
      )}
    </>
  );
}
function Problems({ list }: { list: { line: number; name: string; message: string }[] }) {
  return <ul className="max-h-60 space-y-1 overflow-y-auto rounded-xl bg-red-50 p-3 text-left text-sm">{list.map((p) => <li key={p.line}><b>Line {p.line} · {p.name}:</b> {p.message}</li>)}</ul>;
}

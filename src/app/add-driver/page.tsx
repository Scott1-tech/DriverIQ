"use client";
import Link from "next/link";
import { useState } from "react";

const STATES = ["TX", "OK", "IL", "GA", "TN", "AR", "FL", "CA", "NY", "PA"];
export default function AddDriver() {
  const [step, setStep] = useState(1);
  const [cdl, setCdl] = useState(""); const [st, setSt] = useState("TX");
  const found = { DataTruck: { name: "—", truck: "—" }, Samsara: { id: "—" }, SambaSafety: { mvr: "—" } };
  return (
    <div className="fade mx-auto max-w-xl space-y-5">
      <h1 className="text-2xl font-bold">Add driver</h1>
      <ol className="flex gap-2">{[1, 2, 3].map((n) => <li key={n} className={`h-2 flex-1 rounded-full ${n <= step ? "bg-[var(--navy)]" : "bg-slate-200"}`} />)}</ol>
      {step === 1 && (
        <form className="card space-y-4 p-5" onSubmit={(e) => { e.preventDefault(); setStep(2); }}>
          <label className="block text-sm font-medium">CDL number<input className="input mt-1" required minLength={5} value={cdl} onChange={(e) => setCdl(e.target.value)} /></label>
          <label className="block text-sm font-medium">State<select className="input mt-1" value={st} onChange={(e) => setSt(e.target.value)}>{STATES.map((s) => <option key={s}>{s}</option>)}</select></label>
          <button className="btn w-full">Look up</button>
        </form>
      )}
      {step === 2 && (
        <form className="card space-y-4 p-5" onSubmit={(e) => { e.preventDefault(); setStep(3); }}>
          <div className="grid grid-cols-3 gap-2 text-center text-xs">
            {Object.keys(found).map((s) => <div key={s} className="rounded-xl bg-amber-50 p-2 text-[var(--watch-text)]">⏸ {s}<div className="text-slate-500">not connected</div></div>)}
          </div>
          <div className="text-xs text-slate-500">Missing fields</div>
          <label className="block text-sm font-medium">Full name<input className="input mt-1" required /></label>
          <label className="block text-sm font-medium">Company<select className="input mt-1">{["PTG", "OSY", "CFT", "RMR", "G1"].map((c) => <option key={c}>{c}</option>)}</select></label>
          <label className="block text-sm font-medium">Truck<input className="input mt-1" required /></label>
          <label className="block text-sm font-medium">Hire date<input type="date" className="input mt-1" required /></label>
          <div className="flex gap-2"><button type="button" className="btn btn-ghost" onClick={() => setStep(1)}>Back</button><button className="btn flex-1">Save</button></div>
        </form>
      )}
      {step === 3 && (
        <div className="card space-y-3 p-6 text-center">
          <div className="text-4xl">✓</div><div className="font-semibold">Driver added</div>
          <span className="pill mx-auto bg-sky-50 text-sky-700">New driver</span>
          <div className="text-xs text-slate-500">CDL {st} ···{cdl.slice(-4)} · score after 30 days or 10 loads</div>
          <Link href="/drivers" className="btn">Done</Link>
        </div>
      )}
    </div>
  );
}

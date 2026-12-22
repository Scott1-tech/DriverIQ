"use client";
import { startTransition, useActionState, useState } from "react";
import type { TeamMember } from "@/db/team";
import { invite, makeLink, setAccess, type TeamResult } from "./actions";

type RoleOption = { id: string; label: string };

function Result({ r }: { r: TeamResult }) {
  const [copied, setCopied] = useState("");
  if (r.error) return <div role="alert" className="rounded-lg bg-red-50 p-2 text-sm text-[var(--act)]">{r.error}</div>;
  if (!r.ok) return null;
  return (
    <div role="status" className="space-y-2 rounded-lg bg-green-50 p-3 text-sm">
      <div className="font-semibold text-[var(--good)]">✓ {r.ok}</div>
      {r.link && <>
        <div>Send this link to them yourself. They choose their own password. It works once, for 7 days.</div>
        <div className="flex gap-2"><input readOnly aria-label="Sign-in link" value={r.link} onFocus={(e) => e.target.select()} className="input min-w-0 flex-1 text-xs" />
          <button type="button" className="btn shrink-0" onClick={async () => { try { await navigator.clipboard.writeText(r.link!); setCopied(r.link!); } catch { /* the field above can be copied by hand */ } }}>{copied === r.link ? "Copied" : "Copy"}</button></div>
      </>}
    </div>
  );
}

export function InviteForm({ companies, roles }: { companies: string[]; roles: RoleOption[] }) {
  const empty = { name: "", email: "", role: "safety_manager", companies: companies.length === 1 ? companies : [] as string[] };
  const [v, setV] = useState(empty);
  // An error keeps what was typed; success clears it for the next person.
  const [r, run, busy] = useActionState<TeamResult, FormData>(async (prev, fd) => { const next = await invite(prev, fd); if (next.ok) startTransition(() => setV(empty)); return next; }, {});
  return (
    <form onSubmit={(e) => { e.preventDefault(); const fd = new FormData(e.currentTarget); startTransition(() => run(fd)); }} className="card space-y-4 p-5">
      <div className="font-semibold">Invite a person</div>
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="block text-sm font-medium">Full name<input name="name" required value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} className="input mt-1" autoComplete="off" /></label>
        <label className="block text-sm font-medium">Email<input name="email" type="email" required value={v.email} onChange={(e) => setV({ ...v, email: e.target.value })} className="input mt-1" autoComplete="off" /></label>
      </div>
      <label className="block text-sm font-medium">Role<select name="role" value={v.role} onChange={(e) => setV({ ...v, role: e.target.value })} className="input mt-1">{roles.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}</select></label>
      <fieldset><legend className="text-sm font-medium">Companies they can see</legend>
        <div className="mt-1 flex flex-wrap gap-2">{companies.map((c) => <label key={c} className="flex min-h-10 items-center gap-2 rounded-xl border border-slate-200 px-3 text-sm"><input type="checkbox" name="companies" value={c} checked={v.companies.includes(c)} onChange={(e) => setV({ ...v, companies: e.target.checked ? [...v.companies, c] : v.companies.filter((x) => x !== c) })} />{c}</label>)}</div>
      </fieldset>
      <Result r={r} />
      <button className="btn w-full" disabled={busy}>{busy ? "Working…" : "Create invite link"}</button>
    </form>
  );
}

export function Member({ p, companies, roles }: { p: TeamMember; companies: string[]; roles: RoleOption[] }) {
  const [saved, save, saving] = useActionState<TeamResult, FormData>(setAccess.bind(null, p.id), {});
  const [link, getLink, linking] = useActionState<TeamResult>(makeLink.bind(null, p.id), {});
  const roleOf = (c: string) => (p.roles as Record<string, string | undefined>)[c];
  const label = (id?: string) => roles.find((x) => x.id === id)?.label;
  const groups = roles.map((x) => ({ ...x, cos: companies.filter((c) => roleOf(c) === x.id) })).filter((x) => x.cos.length).reverse();
  const head = (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
      <div className="min-w-0 flex-1"><div className="font-medium">{p.name || p.email}{p.self && <span className="font-normal text-slate-600"> · you</span>}</div>{p.name && <div className="truncate text-xs text-slate-600">{p.email}</div>}
        <div className="text-xs text-slate-600">{groups.map((g) => `${label(g.id)}: ${g.cos.join(", ")}`).join(" · ")}</div></div>
      <span className={`pill ${p.lastSignIn ? "bg-slate-100 text-slate-600" : "bg-amber-50 text-[var(--watch-text)]"}`}>{p.lastSignIn ? `Last sign-in ${p.lastSignIn.slice(0, 10)}` : p.linkOpen ? "Invited" : "Link expired"}</span>
    </div>
  );
  if (p.self) return <div className="py-3">{head}</div>;
  return (
    <details className="py-3">
      <summary className="cursor-pointer list-none">{head}<span className="text-xs font-semibold text-sky-700">Change</span></summary>
      <div className="mt-3 space-y-3 rounded-xl bg-slate-50 p-3">
        <form action={save} className="space-y-3">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">{companies.map((c) => <label key={c} className="block text-sm font-medium">{c}<select name={`role_${c}`} defaultValue={roleOf(c) ?? "none"} className="input mt-1"><option value="none">No access</option>{roles.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}</select></label>)}</div>
          <div className="flex flex-wrap gap-2"><button className="btn" disabled={saving}>{saving ? "Saving…" : "Save access"}</button>
            <button name="remove" value="1" className="btn btn-ghost text-[var(--act)]" disabled={saving} onClick={(e) => { if (!confirm(`Remove ${p.name || p.email} from ${companies.filter(roleOf).join(", ")}?`)) e.preventDefault(); }}>Remove from team</button></div>
          <Result r={saved} />
        </form>
        {p.canLink && <form action={getLink} className="space-y-2"><button className="btn btn-ghost" disabled={linking}>{p.lastSignIn ? "Forgot password: new link" : "New invite link"}</button><Result r={link} /></form>}
      </div>
    </details>
  );
}

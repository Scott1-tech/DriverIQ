"use client";
import { useActionState, useState } from "react";
import { privateLink, type PrivateLinkResult } from "./actions";

export function PrivateLink({ made }: { made: string | null }) {
  const [r, run, busy] = useActionState<PrivateLinkResult, FormData>(privateLink, {});
  const [copied, setCopied] = useState("");
  const on = r.link ? true : r.off ? false : !!made;
  return (
    <form action={run} className="space-y-3 text-sm">
      <p className="text-slate-600">One secret link that signs you in without a password. Save it as a bookmark on your phone and computer.</p>
      {r.error && <div role="alert" className="rounded-lg bg-red-50 p-2 text-[var(--act)]">{r.error}</div>}
      {r.off && <div role="status" className="rounded-lg bg-green-50 p-2 text-[var(--good)]">✓ Turned off. The old link no longer works.</div>}
      {r.link && (
        <div role="status" className="space-y-2 rounded-lg bg-green-50 p-3">
          <div className="font-semibold text-[var(--good)]">✓ Your link is ready. It is shown only this once.</div>
          <div className="flex gap-2"><input readOnly aria-label="Private link" value={r.link} onFocus={(e) => e.target.select()} className="input min-w-0 flex-1 text-xs" />
            <button type="button" className="btn btn-ghost shrink-0" onClick={async () => { try { await navigator.clipboard.writeText(r.link!); setCopied(r.link!); } catch { /* the field can be copied by hand */ } }}>{copied === r.link ? "Copied" : "Copy"}</button></div>
          <a href={r.link.replace("/enter#", "/enter?save=1#")} className="btn w-full text-center">Open it and save the bookmark</a>
          <div className="text-slate-600">For your other devices, copy the link and send it only to yourself. Whoever has it gets in as you.</div>
        </div>
      )}
      {on && !r.link && <div className="font-medium">Your link is on{made ? `, made ${made.slice(0, 10)}` : ""}. Lost it? Make a new one.</div>}
      <div className="flex flex-wrap gap-2">
        <button name="do" value="make" className={r.link ? "btn btn-ghost" : "btn"} disabled={busy} onClick={(e) => { if (on && !confirm("Make a new link? The old one stops working and your other devices are signed out.")) e.preventDefault(); }}>{busy ? "Working…" : on ? "Make a new link" : "Create my private link"}</button>
        {on && <button name="do" value="off" className="btn btn-ghost text-[var(--act)]" disabled={busy} onClick={(e) => { if (!confirm("Turn off your private link? Your other devices are signed out.")) e.preventDefault(); }}>Turn off</button>}
      </div>
    </form>
  );
}

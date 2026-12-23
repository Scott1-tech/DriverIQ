"use client";
import { useEffect, useRef, useState } from "react";
import { enter } from "./actions";

/** The secret sits after "#": browsers never send that part, so it stays out of server logs and link previews. */
export function Enter({ signedIn }: { signedIn: boolean }) {
  const [view, setView] = useState<"wait" | "save" | { error: string }>("wait");
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const token = window.location.hash.slice(1), saving = new URLSearchParams(window.location.search).has("save");
    if (saving && signedIn && token) {
      window.history.replaceState(null, "", `/enter#${token}`); // the address bar now holds exactly what to bookmark
      void Promise.resolve().then(() => setView("save"));
      return;
    }
    if (signedIn) return window.location.replace("/");
    (token ? enter(token) : Promise.resolve("This link is not complete. Open the whole link you saved."))
      .catch(() => "No connection. Check your internet, then open your link again.")
      .then((error) => (error ? setView({ error }) : window.location.replace("/")));
  }, [signedIn]);
  if (view === "wait") return <p className="text-sm" role="status">Signing you in…</p>;
  if (view === "save") return (
    <>
      <p className="font-semibold">Save this page now</p>
      <ul className="list-disc space-y-1 pl-5 text-sm text-slate-700">
        <li><b>Computer:</b> press Ctrl + D (Mac: ⌘ + D)</li>
        <li><b>iPhone:</b> tap Share, then Add Bookmark</li>
        <li><b>Android:</b> tap ⋮, then the star</li>
      </ul>
      <p className="text-sm text-slate-600">Next time, open the bookmark and you are in. Keep it to yourself: whoever has this link gets in as you.</p>
      <a href="/" className="btn w-full text-center">I saved it, open DriverIQ</a>
    </>
  );
  return <><p role="alert" className="text-sm">{view.error}</p><a href="/login" className="btn w-full text-center">Sign in with email</a></>;
}

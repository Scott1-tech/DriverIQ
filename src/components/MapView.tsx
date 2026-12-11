"use client";
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { Pin } from "./geo";
import "leaflet/dist/leaflet.css";
import "leaflet.markercluster/dist/MarkerCluster.css";
import "leaflet.markercluster/dist/MarkerCluster.Default.css";

/** Live, zoomable map (Leaflet + OpenStreetMap tiles). Swap the provider here only. Falls back to `fallback` if it can't load. */
export function MapView({ pins, fallback }: { pins: Pin[]; fallback: ReactNode }) {
  const el = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let map: import("leaflet").Map | undefined;
    let cancelled = false;
    (async () => {
      try {
        const L = (await import("leaflet")).default;
        (window as unknown as { L: typeof L }).L = L;
        await import("leaflet.markercluster");
        if (cancelled || !el.current) return;
        map = L.map(el.current, { scrollWheelZoom: false }).setView([38.5, -95], 4);
        const tiles = L.tileLayer(process.env.NEXT_PUBLIC_MAP_TILES ?? "https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 12, attribution: "© OpenStreetMap" }).addTo(map);
        let tileErrors = 0;
        tiles.on("tileerror", () => { if (++tileErrors > 12) setFailed(true); });
        const group = (L as unknown as { markerClusterGroup: (o: object) => import("leaflet").LayerGroup }).markerClusterGroup({ showCoverageOnHover: false, maxClusterRadius: 40 });
        for (const p of pins) {
          const m = L.circleMarker([p.lat, p.lng], { radius: p.size, color: "#fff", weight: 1, fillColor: p.color, fillOpacity: 0.9 });
          m.bindTooltip(p.label);
          m.bindPopup(`<div style="font:12px Inter,sans-serif"><b>${p.label}</b><br/><span style="color:#64748b">Pin: ${p.placement}</span><br/><a href="${p.href}">Open →</a></div>`);
          m.on("click", () => m.openPopup());
          group.addLayer(m);
        }
        group.addTo(map);
      } catch { setFailed(true); }
    })();
    return () => { cancelled = true; map?.remove(); };
  }, [pins]);
  if (failed) return <>{fallback}</>;
  return (
    <>
      <div ref={el} className="h-[380px] w-full overflow-hidden rounded-xl bg-slate-100" role="application" aria-label="Inspection and crash map" />
    </>
  );
}

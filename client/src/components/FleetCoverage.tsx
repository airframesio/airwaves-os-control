import { useState } from "react";
import { CircleMarker, MapContainer, Tooltip } from "react-leaflet";
import { BASEMAPS } from "@/lib/mapLayers";
import BasemapLayer from "@/components/BasemapLayer";
import { useDecodedMessages } from "@/hooks/useAirwavesApi";
import { fleetPoints } from "@/lib/fleetCoverage";
import type { FleetNode } from "@/lib/api";

const colors = ["#007f83", "#a739cb", "#bf5300", "#175ec5", "#ae2848", "#4d7800"];
export default function FleetCoverage({ peers }: { peers: FleetNode[] }) {
  const { data, isLoading, isError } = useDecodedMessages();
  const [filter, select] = useState("");
  const [fit, refit] = useState(0);
  const nodes = new Map(peers.map((p, i) => [p.id, { name: p.name || p.hostname, color: colors[i % colors.length] }]));
  const selected = nodes.has(filter) ? filter : "";
  const points = fleetPoints(data ?? [], new Set(nodes.keys()));
  const visible = points.filter(p => !selected || p.source === selected);
  if (isLoading) return <p>Loading reported positions…</p>;
  if (isError && !data) return <p>Could not read the primary’s message buffer.</p>;
  return <section className="space-y-3 pt-3 text-sm">
    {isError && <p role="status">Refresh failed. Showing the last available sample.</p>}
    <p>Positions reported by paired receivers in the primary’s last 1,000 messages.</p>
    <div className="flex flex-wrap gap-2">
      <button type="button" className="rounded border p-2 aria-pressed:bg-muted" aria-pressed={!selected} onClick={() => select("")}>All ({points.length})</button>
      {Array.from(nodes).map(([id, node]) => <button type="button" key={id} aria-pressed={selected === id}
        className="rounded border p-2 aria-pressed:bg-muted" onClick={() => select(id)}>
        <span style={{color: node.color}}>●</span> {node.name} ({points.filter(p => p.source === id).length})
      </button>)}
      {visible.length > 0 && <button type="button" className="ml-auto rounded border p-2" onClick={() => refit(n => n + 1)}>Fit sample</button>}
    </div>
    {visible.length ? <MapContainer key={JSON.stringify([selected, fit])} bounds={visible.map(p => [p.lat, p.lon])} boundsOptions={{padding:[28,28],maxZoom:10}}
      className="relative z-0 h-80 w-full rounded-lg" scrollWheelZoom={false}>
      <BasemapLayer basemap={BASEMAPS.find(b => b.id === "streets")!} />
      {visible.map(p => <CircleMarker key={p.key} center={[p.lat,p.lon]} radius={5}
        pathOptions={{ color: "#fff", weight: 1, fillColor: nodes.get(p.source)?.color, fillOpacity: .85 }}>
        <Tooltip>{nodes.get(p.source)?.name} · {p.decoder} · {p.time}</Tooltip>
      </CircleMarker>)}
    </MapContainer> : <p>No positions in this sample. Check that the secondary shares a decoder that reports coordinates.</p>}
  </section>;
}

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { TileLayer, useMap } from "react-leaflet";
import type { Layer } from "leaflet";
import type { Map as MaplibreMap } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
// MapLibre 6 runs its tile parsing in a separate worker file.
import maplibreWorkerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";
import type { Basemap } from "@/lib/mapLayers";

/** How long the vector style may take to draw before the raster tiles take over. */
const LOAD_TIMEOUT_MS = 20_000;

/** Why MapLibre can't draw here, or null when WebGL is available. */
function webglProblem(): string | null {
  try {
    const canvas = document.createElement("canvas");
    const gl = canvas.getContext("webgl2") ?? canvas.getContext("webgl");
    if (!gl) return "this browser has WebGL turned off (hardware acceleration)";
    (gl.getExtension("WEBGL_lose_context") as { loseContext(): void } | null)?.loseContext();
    return null;
  } catch {
    return "this browser can't use WebGL";
  }
}

const message = (e: unknown) => (e instanceof Error ? e.message : String(e ?? "unknown error"));

/**
 * The basemap as a MapLibre vector style drawn under the Leaflet map, the
 * same styles the other Airframes maps use. MapLibre is loaded on first use,
 * so pages without a map don't download it. When it can't draw (no WebGL, the
 * style or its tiles can't be reached, MapLibre fails to start) the call to
 * `onFail` switches the map to the basemap's raster tiles.
 */
function VectorBasemap({ basemap, onFail }: { basemap: Basemap; onFail: (reason: string) => void }) {
  const map = useMap();
  const onFailRef = useRef(onFail);
  onFailRef.current = onFail;
  useEffect(() => {
    let layer: Layer | null = null;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const fail = (reason: string) => {
      if (cancelled) return;
      cancelled = true;
      clearTimeout(timer);
      console.warn(`Basemap ${basemap.id}: ${reason}; using raster tiles`);
      if (layer) map.removeLayer(layer);
      layer = null;
      onFailRef.current(reason);
    };

    const problem = webglProblem();
    if (problem) {
      fail(problem);
      return;
    }

    // The map counts as working once MapLibre has loaded its style. A missing
    // sprite, glyph or tile on its own only leaves a gap, so such errors are
    // kept as the reason and only fail the map if it never loads.
    let loaded = false;
    let firstError = "";
    timer = setTimeout(() => {
      if (!loaded) fail(firstError || "the map took too long to load");
    }, LOAD_TIMEOUT_MS);
    Promise.all([import("maplibre-gl"), import("@maplibre/maplibre-gl-leaflet"), import("@/lib/mapStyles")])
      .then(async ([maplibregl, plugin, styles]) => {
        const style = await styles.loadBasemapStyle(basemap.id);
        if (cancelled) return;
        maplibregl.setWorkerUrl(new URL(maplibreWorkerUrl, window.location.href).href);
        layer = plugin.maplibreGL({ style, interactive: false });
        layer.addTo(map);
        const gl = (layer as unknown as { getMaplibreMap(): MaplibreMap }).getMaplibreMap();
        gl.once("load", () => {
          loaded = true;
          clearTimeout(timer);
        });
        gl.on("error", (e: { error?: unknown }) => {
          const reason = message(e.error);
          // Without its worker or WebGL, MapLibre can't draw anything at all.
          if (/worker|webgl/i.test(reason)) return fail(reason);
          if (!firstError) {
            firstError = reason;
            console.warn(`Basemap ${basemap.id}: ${reason}`);
          }
        });
      })
      .catch((e) => fail(message(e)));

    return () => {
      cancelled = true;
      clearTimeout(timer);
      if (layer) map.removeLayer(layer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, basemap.id]);
  return null;
}

/** Raster tiles: the fallback when the vector style can't be drawn. */
function RasterBasemap({ basemap, reason }: { basemap: Basemap; reason: string }) {
  const map = useMap();
  const tiles = basemap.fallback;
  const className = `airwaves-basemap-${basemap.id}`;
  return (
    <>
      {tiles.filter && <style>{`.${className} { filter: ${tiles.filter}; }`}</style>}
      <TileLayer
        key={basemap.id}
        className={className}
        attribution={tiles.attribution}
        url={tiles.url}
        {...(tiles.subdomains ? { subdomains: tiles.subdomains } : {})}
        maxNativeZoom={tiles.maxNativeZoom ?? 19}
        maxZoom={20}
      />
      {createPortal(
        <div
          className="pointer-events-auto absolute bottom-1 left-1/2 z-[1000] -translate-x-1/2 rounded-md border border-border/60 bg-background/85 px-2 py-0.5 text-[10px] text-muted-foreground shadow-sm backdrop-blur"
          title={reason}
        >
          Simple map: {reason}
        </div>,
        map.getContainer(),
      )}
    </>
  );
}

/** A basemap from mapLayers.ts: a MapLibre vector style, else its raster tiles. No key needed. */
export default function BasemapLayer({ basemap }: { basemap: Basemap }) {
  const [failed, setFailed] = useState<{ id: string; reason: string } | null>(null);
  // Every basemap gets its own try: one failing style doesn't rule out the others.
  const reason = failed?.id === basemap.id ? failed.reason : null;
  if (reason) return <RasterBasemap basemap={basemap} reason={reason} />;
  return <VectorBasemap key={basemap.id} basemap={basemap} onFail={(r) => setFailed({ id: basemap.id, reason: r })} />;
}

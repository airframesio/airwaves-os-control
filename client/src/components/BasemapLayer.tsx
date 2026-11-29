import { useEffect } from "react";
import { TileLayer, useMap } from "react-leaflet";
import type { Layer } from "leaflet";
import "maplibre-gl/dist/maplibre-gl.css";
// MapLibre 6 runs its tile parsing in a separate worker file.
import maplibreWorkerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";
import type { Basemap } from "@/lib/mapLayers";

/**
 * A MapLibre vector style (OpenFreeMap) drawn under a Leaflet map. MapLibre
 * is loaded on first use, so pages without a map don't download it.
 */
function VectorBasemap({ style, attribution }: { style: string; attribution: string }) {
  const map = useMap();
  useEffect(() => {
    let layer: Layer | null = null;
    let cancelled = false;
    void Promise.all([import("maplibre-gl"), import("@maplibre/maplibre-gl-leaflet")]).then(([maplibregl, plugin]) => {
      if (cancelled) return;
      maplibregl.setWorkerUrl(new URL(maplibreWorkerUrl, window.location.href).href);
      layer = plugin.maplibreGL({ style, interactive: false });
      layer.addTo(map);
    });
    map.attributionControl?.addAttribution(attribution);
    return () => {
      cancelled = true;
      map.attributionControl?.removeAttribution(attribution);
      if (layer) map.removeLayer(layer);
    };
  }, [map, style, attribution]);
  return null;
}

/** A basemap from mapLayers.ts: a vector style or raster tiles, no key needed. */
export default function BasemapLayer({ basemap }: { basemap: Basemap }) {
  if (basemap.style) return <VectorBasemap key={basemap.id} style={basemap.style} attribution={basemap.attribution} />;
  return (
    <TileLayer
      key={basemap.id}
      attribution={basemap.attribution}
      url={basemap.url!}
      {...(basemap.subdomains ? { subdomains: basemap.subdomains } : {})}
      maxNativeZoom={basemap.maxNativeZoom ?? 19}
      maxZoom={20}
    />
  );
}

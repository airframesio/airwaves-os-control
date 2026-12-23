import { useMemo } from "react";
import { cn } from "@/lib/utils";

interface FleetNode {
  id: string;
  name?: string;
  hostname?: string;
  status?: string; // "online" | "offline"
  isLocal?: boolean;
}

/**
 * Fleet reachability: a hub-and-spoke graph with the local node at the
 * center and peers on each side. Lines show health status only.
 */
export default function FleetTopology({ nodes }: { nodes: FleetNode[] }) {
  const W = 760;
  const H = 160 + Math.max(1, Math.ceil((nodes.length - 1) / 2)) * 76;
  const cx = W / 2;
  const cy = H / 2;

  const local = nodes.find((n) => n.isLocal) ?? nodes[0];
  const peers = nodes.filter((n) => n !== local);

  const placed = useMemo(() => peers.map((node, i) => {
    const count = Math.ceil((peers.length - (i % 2)) / 2);
    return { node, x: i % 2 ? W - 136 : 136, y: cy + (Math.floor(i / 2) - (count - 1) / 2) * 76 };
  }), [peers, cy]);
  const label = (node?: FleetNode) => {
    const value = node?.name || node?.hostname || node?.id || "This node";
    return value.length > 29 ? value.slice(0, 26) + "…" : value;
  };

  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      className="w-full h-auto select-none"
      role="img"
      aria-label="Fleet topology"
    >
      <defs>
        <radialGradient id="hubGlow" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="hsl(var(--primary))" stopOpacity="0.25" />
          <stop offset="100%" stopColor="hsl(var(--primary))" stopOpacity="0" />
        </radialGradient>
      </defs>

      {/* Paired links */}
      {placed.map(({ node, x, y }, i) => {
        const online = (node.status ?? "online") === "online";
        return (
          <g key={node.id ?? i}>
            <line
              x1={cx}
              y1={cy}
              x2={x}
              y2={y}
              stroke={online ? "hsl(var(--primary))" : "hsl(var(--muted-foreground))"}
              strokeOpacity={online ? 0.35 : 0.15}
              strokeWidth={1.5}
            />
          </g>
        );
      })}

      {/* Hub (local node) */}
      <circle cx={cx} cy={cy} r={46} fill="url(#hubGlow)" />
      <circle cx={cx} cy={cy} r={22} fill="hsl(var(--primary))" fillOpacity={0.15} stroke="hsl(var(--primary))" strokeWidth={2}>

      </circle>
      <text x={cx} y={cy + 40} textAnchor="middle" className="fill-foreground text-[13px] font-medium">
        <title>{local?.name || local?.hostname || local?.id}</title>
        {label(local)}
      </text>
      <text x={cx} y={cy + 4} textAnchor="middle" className="fill-primary text-[13px] font-bold">
        HUB
      </text>

      {/* Peer nodes */}
      {placed.map(({ node, x, y }, i) => {
        const online = (node.status ?? "online") === "online";
        return (
          <g key={`peer-${node.id ?? i}`}>
            <title>{node.name || node.hostname || node.id} · {node.id} · {online ? "Online" : "Offline"}</title>
            <circle
              cx={x}
              cy={y}
              r={16}
              fill={online ? "hsl(var(--primary))" : "hsl(var(--muted))"}
              fillOpacity={online ? 0.18 : 0.4}
              stroke={online ? "hsl(var(--primary))" : "hsl(var(--muted-foreground))"}
              strokeWidth={1.5}
            />
            <circle
              cx={x + 12}
              cy={y - 12}
              r={3}
              className={cn(online ? "fill-emerald-500" : "fill-zinc-500")}
            />
            <text x={x} y={y + 32} textAnchor="middle" className="fill-muted-foreground text-[13px]">
              {label(node)}
            </text>
          </g>
        );
      })}

      {peers.length === 0 && (
        <text x={cx} y={cy + 80} textAnchor="middle" className="fill-muted-foreground text-[13px]">
          No paired nodes yet — pair a device to see data paths.
        </text>
      )}
    </svg>
  );
}

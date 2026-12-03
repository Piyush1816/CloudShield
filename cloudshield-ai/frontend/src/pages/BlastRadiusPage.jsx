import React, { useEffect, useState, useMemo } from 'react';
import { Network, AlertTriangle, ShieldCheck } from 'lucide-react';
import { AppShell } from '../components/layout/AppShell.jsx';
import { StatusBadge } from '../components/common/StatusBadge.jsx';
import { api } from '../services/api.js';

export function BlastRadiusPage() {
  const [graph, setGraph] = useState({ nodes: [], edges: [], riskAssessments: [] });
  const [selectedNodeId, setSelectedNodeId] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api
      .getBlastRadius()
      .then((d) => {
        setGraph(d);
        if (d.nodes?.[0]) setSelectedNodeId(d.nodes[0].id);
      })
      .finally(() => setLoading(false));
  }, []);

  // Deterministic clean 2-column / radial SVG layout
  const positioned = useMemo(() => {
    const projects = graph.nodes.filter((n) => n.kind === 'project');
    const resources = graph.nodes.filter((n) => n.kind === 'resource');
    const coords = new Map();

    projects.forEach((p, idx) => {
      coords.set(p.id, { x: 160, y: 70 + idx * 105, node: p });
    });
    resources.forEach((r, idx) => {
      coords.set(r.id, { x: 560, y: 45 + idx * 52, node: r });
    });
    return coords;
  }, [graph]);

  const svgHeight = Math.max(460, graph.nodes.filter((n) => n.kind === 'resource').length * 55 + 60);

  return (
    <AppShell>
      <div className="space-y-5">
        <div>
          <h1 className="text-2xl sm:text-3xl font-display font-bold text-white flex items-center gap-2.5">
            <Network className="w-7 h-7 text-cyan-400" />
            <span>Cross-Project Blast-Radius & Dependency Graph</span>
          </h1>
          <p className="text-xs text-slate-400 mt-1">
            Verified ownership and dependency edges (solid cyan) vs inferred cross-project shared links (dashed amber).
          </p>
        </div>

        <div className="grid lg:grid-cols-12 gap-4">
          <div className="lg:col-span-8 glass-panel rounded-3xl p-4 overflow-x-auto">
            {loading ? (
              <div className="py-20 text-center text-xs font-mono text-cyan-300">Computing Dependency Topology...</div>
            ) : (
              <svg viewBox={`0 0 820 ${svgHeight}`} className="w-full min-w-[640px]">
                {/* Edges */}
                {graph.edges.map((e, idx) => {
                  const a = positioned.get(e.from);
                  const b = positioned.get(e.to);
                  if (!a || !b) return null;
                  const highlighted = selectedNodeId === e.from || selectedNodeId === e.to;
                  return (
                    <path
                      key={idx}
                      d={`M ${a.x + 80} ${a.y} C ${(a.x + b.x) / 2} ${a.y}, ${(a.x + b.x) / 2} ${b.y}, ${b.x - 95} ${b.y}`}
                      fill="none"
                      stroke={e.inferred ? '#f59e0b' : highlighted ? '#22d3ee' : '#334155'}
                      strokeWidth={highlighted ? 2.4 : 1.4}
                      strokeDasharray={e.inferred ? '6 4' : undefined}
                      opacity={highlighted ? 0.95 : 0.6}
                    />
                  );
                })}

                {/* Nodes */}
                {[...positioned.values()].map(({ x, y, node }) => {
                  const isSel = node.id === selectedNodeId;
                  const fill =
                    node.status === 'protected'
                      ? '#4c1d95'
                      : node.criticality === 'shared'
                        ? '#0f766e'
                        : node.kind === 'project'
                          ? '#0c1938'
                          : '#091224';
                  const stroke = isSel ? '#22d3ee' : node.status === 'protected' ? '#a78bfa' : '#38bdf844';

                  return (
                    <g
                      key={node.id}
                      transform={`translate(${x}, ${y})`}
                      onClick={() => setSelectedNodeId(node.id)}
                      className="cursor-pointer"
                    >
                      <rect
                        x={node.kind === 'project' ? -95 : -95}
                        y={-20}
                        width={node.kind === 'project' ? 190 : 230}
                        height={40}
                        rx={12}
                        fill={fill}
                        stroke={stroke}
                        strokeWidth={isSel ? 2 : 1}
                      />
                      <text x={-80} y={-2} fill="#f8fafc" fontSize="11" fontWeight="600">
                        {node.label}
                      </text>
                      <text x={-80} y={12} fill="#94a3b8" fontSize="9.5" fontFamily="monospace">
                        {node.kind === 'project'
                          ? `${node.status.toUpperCase()} · $${node.budget}`
                          : `${node.resourceType} · ${node.status} · ${node.criticality}`}
                      </text>
                    </g>
                  );
                })}
              </svg>
            )}
          </div>

          <div className="lg:col-span-4 space-y-3">
            <div className="glass-panel rounded-3xl p-5 space-y-3">
              <h2 className="text-sm font-display font-bold text-white flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-400" />
                <span>Blast-Radius Impact Assessments</span>
              </h2>
              <div className="space-y-3 max-h-[460px] overflow-y-auto pr-1">
                {graph.riskAssessments.map((ra) => (
                  <div key={ra.projectId} className="p-3.5 rounded-2xl bg-slate-950/75 border border-slate-800 space-y-2 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-white">{ra.projectName}</span>
                      <StatusBadge status={ra.status} compact />
                    </div>
                    <div className="text-[11px] text-slate-400">
                      Shared resources:{' '}
                      <span className="font-mono text-cyan-300">{ra.sharedResourcesOwned.join(', ') || 'None'}</span>
                    </div>
                    <div className="text-[11px] text-slate-400">
                      Downstream impacted projects:{' '}
                      <span className="text-amber-300 font-semibold">
                        {ra.downstreamImpactedProjects.join(', ') || 'Isolated'}
                      </span>
                    </div>
                    <div className="pt-1 border-t border-slate-800/80 space-y-1">
                      {ra.isolationRecommendations.map((rec, i) => (
                        <div key={i} className="text-[11px] text-slate-300 flex items-start gap-1.5">
                          <ShieldCheck className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" />
                          <span>{rec}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
    </AppShell>
  );
}

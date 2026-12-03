import React from 'react';
import { ShieldAlert, CheckCircle2, AlertTriangle, ShieldCheck } from 'lucide-react';

const STATUS_MAP = {
  healthy: {
    label: 'Healthy',
    classes: 'bg-cyan-500/15 text-cyan-300 border-cyan-400/35',
    dot: 'bg-cyan-400',
    Icon: CheckCircle2,
  },
  warning: {
    label: 'Budget Warning',
    classes: 'bg-amber-500/15 text-amber-300 border-amber-400/40',
    dot: 'bg-amber-400',
    Icon: AlertTriangle,
  },
  critical: {
    label: 'Critical',
    classes: 'bg-rose-500/15 text-rose-300 border-rose-400/45',
    dot: 'bg-rose-400',
    Icon: ShieldAlert,
  },
  protected: {
    label: 'Protected Mode',
    classes: 'bg-violet-500/20 text-violet-200 border-violet-400/50',
    dot: 'bg-violet-400',
    Icon: ShieldCheck,
  },
};

export function StatusBadge({ status = 'healthy', compact = false }) {
  const cfg = STATUS_MAP[status] || STATUS_MAP.healthy;
  const Icon = cfg.Icon;

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium tracking-wide ${cfg.classes}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${cfg.dot} animate-pulse`} />
      {!compact && <Icon className="h-3.5 w-3.5" />}
      <span>{cfg.label}</span>
    </span>
  );
}

export function DataModeBadge({ isDemo }) {
  return isDemo ? (
    <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-400/40 bg-amber-500/15 px-2.5 py-0.5 text-[11px] font-mono uppercase tracking-wider text-amber-300">
      Demo Simulation
    </span>
  ) : (
    <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-400/40 bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-mono uppercase tracking-wider text-emerald-300">
      Connected AWS
    </span>
  );
}

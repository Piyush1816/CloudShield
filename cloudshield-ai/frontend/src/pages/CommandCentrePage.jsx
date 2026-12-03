import React, { useEffect, useState, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import {
  ShieldAlert,
  TrendingUp,
  Layers,
  Sparkles,
  ArrowUpRight,
  Zap,
  RotateCcw,
  Plus,
  AlertTriangle,
  Activity,
} from 'lucide-react';
import { AppShell } from '../components/layout/AppShell.jsx';
import { CloudCommandScene } from '../components/3d/CloudCommandScene.jsx';
import { AnimatedNumber } from '../components/common/AnimatedNumber.jsx';
import { StatusBadge, DataModeBadge } from '../components/common/StatusBadge.jsx';
import { api } from '../services/api.js';

export function CommandCentrePage() {
  const navigate = useNavigate();
  const [overview, setOverview] = useState(null);
  const [projects, setProjects] = useState([]);
  const [selectedId, setSelectedId] = useState(null);
  const [loading, setLoading] = useState(true);
  const [simBusy, setSimBusy] = useState(false);
  const [banner, setBanner] = useState(null);

  const loadCommandData = useCallback(async () => {
    try {
      const [ov, pr] = await Promise.all([api.getOverview(), api.listProjects()]);
      setOverview(ov);
      setProjects(pr.projects || []);
      setSelectedId((prev) => {
        if (prev && pr.projects?.some((p) => p.id === prev)) return prev;
        const prot = pr.projects?.find((p) => p.status === 'protected');
        return prot?.id || pr.projects?.[0]?.id || null;
      });
    } catch (err) {
      setBanner({ type: 'error', text: err.message });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadCommandData();
  }, [loadCommandData]);

  const selectedProject = projects.find((p) => p.id === selectedId) || null;

  const handleSimulateSpike = async (targetPct) => {
    if (!selectedProject?.is_demo) return;
    setSimBusy(true);
    setBanner(null);
    try {
      const res = await api.simulateDemoSpend({
        projectId: selectedProject.id,
        targetPercentage: targetPct,
      });
      setBanner({
        type: res.evaluation?.protectionTriggered ? 'warning' : 'info',
        text: `DEMO SIMULATION: ${selectedProject.name} updated to ${res.evaluation?.percentageConsumed}% ($${res.newTotalSpend} / $${selectedProject.monthly_budget}). ${
          res.guardResult?.triggered ? 'Budget Guard triggered!' : ''
        }`,
      });
      await loadCommandData();
    } catch (err) {
      setBanner({ type: 'error', text: err.message });
    } finally {
      setSimBusy(false);
    }
  };

  return (
    <AppShell>
      <div className="space-y-4">
        {/* Top Demo / Status Alert Strip */}
        {overview?.hasDemoProjects && (
          <div className="glass-panel rounded-2xl px-4 py-2.5 border-amber-400/30 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2 text-amber-200">
              <Zap className="w-4 h-4 text-amber-400 shrink-0" />
              <span>
                <strong>DEMO SIMULATION ENVIRONMENT ACTIVE:</strong> Sample projects (EcoTrack, Project Alpha, Beta, Gamma)
                use simulated billing telemetry. Live AWS billing requires IAM AssumeRole connection.
              </span>
            </div>
            <button
              type="button"
              onClick={() => navigate('/aws')}
              className="text-cyan-300 hover:text-cyan-200 font-medium underline underline-offset-4"
            >
              Connect Live AWS Account
            </button>
          </div>
        )}

        {banner && (
          <motion.div
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            className={`p-3 rounded-2xl border text-xs flex items-center justify-between ${
              banner.type === 'error'
                ? 'bg-rose-500/15 border-rose-500/40 text-rose-200'
                : banner.type === 'warning'
                  ? 'bg-amber-500/15 border-amber-400/40 text-amber-100'
                  : 'bg-cyan-500/15 border-cyan-400/40 text-cyan-100'
            }`}
          >
            <span>{banner.text}</span>
            <button type="button" onClick={() => setBanner(null)} className="text-xs opacity-70 hover:opacity-100 ml-3">
              Dismiss
            </button>
          </motion.div>
        )}

        {/* HUD Metric Strip */}
        <div className="grid grid-cols-2 md:grid-cols-4 xl:grid-cols-7 gap-3">
          {[
            {
              label: 'Total Budget',
              val: overview?.totalMonthlyBudget || 0,
              prefix: '$',
              accent: 'text-cyan-300',
              sub: `${overview?.projectCount || 0} Projects`,
            },
            {
              label: 'Actual Spend',
              val: overview?.totalActualSpend || 0,
              prefix: '$',
              accent: 'text-white',
              sub: 'Recorded MTD',
            },
            {
              label: 'Forecast Month',
              val: overview?.totalForecastSpend || 0,
              prefix: '$',
              accent: 'text-blue-300',
              sub: 'Burn Projection',
            },
            {
              label: 'Under Warning',
              val: (overview?.warningProjectsCount || 0) + (overview?.criticalProjectsCount || 0),
              decimals: 0,
              accent: 'text-amber-300',
              sub: '75%+ Consumed',
            },
            {
              label: 'Protected Mode',
              val: overview?.protectedProjectsCount || 0,
              decimals: 0,
              accent: 'text-violet-300',
              sub: 'Guarded Projects',
            },
            {
              label: 'Est. Savings',
              val: overview?.estimatedOptimizationSavings || 0,
              prefix: '$',
              accent: 'text-emerald-300',
              sub: 'Open Findings',
            },
            {
              label: 'Unallocated',
              val: overview?.unallocatedSpending || 0,
              prefix: '$',
              accent: 'text-rose-300',
              sub: 'Untagged Spend',
            },
          ].map((tile) => (
            <div key={tile.label} className="glass-panel rounded-2xl p-3.5">
              <div className="text-[11px] font-mono uppercase tracking-wider text-slate-400">{tile.label}</div>
              <div className={`text-xl sm:text-2xl font-display font-bold mt-1 ${tile.accent}`}>
                <AnimatedNumber value={tile.val} prefix={tile.prefix || ''} decimals={tile.decimals ?? 2} />
              </div>
              <div className="text-[11px] text-slate-400 mt-0.5">{tile.sub}</div>
            </div>
          ))}
        </div>

        {/* Main 3D Command Scene + Contextual Inspector */}
        <div className="grid lg:grid-cols-12 gap-4 items-stretch">
          <div className="lg:col-span-8 glass-panel rounded-3xl p-2 border-cyan-400/25 h-[500px] lg:h-[580px] relative">
            {loading ? (
              <div className="w-full h-full flex items-center justify-center text-sm text-cyan-300 font-mono">
                Initializing 3D Cloud Command Topology...
              </div>
            ) : projects.length === 0 ? (
              <div className="w-full h-full flex flex-col items-center justify-center gap-3 text-center p-6">
                <Layers className="w-10 h-10 text-cyan-400" />
                <div className="text-lg font-display font-semibold text-white">No Cloud Projects Registered</div>
                <p className="text-xs text-slate-400 max-w-md">
                  Create your first cloud project with a monthly budget to visualise it inside the 3D Command Centre.
                </p>
                <button
                  type="button"
                  onClick={() => navigate('/projects')}
                  className="px-4 py-2 rounded-full bg-cyan-500 text-slate-950 text-xs font-semibold flex items-center gap-1.5"
                >
                  <Plus className="w-4 h-4" /> Create Project
                </button>
              </div>
            ) : (
              <CloudCommandScene
                projects={projects}
                selectedProjectId={selectedId}
                onSelectProject={setSelectedId}
                totalSpend={overview?.totalActualSpend || 0}
                totalBudget={overview?.totalMonthlyBudget || 100}
              />
            )}
          </div>

          {/* Right Contextual Node Inspector */}
          <div className="lg:col-span-4 flex flex-col gap-4">
            <div className="glass-panel rounded-3xl p-5 flex-1 flex flex-col justify-between space-y-4">
              {selectedProject ? (
                <>
                  <div className="space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2 flex-wrap">
                          <h2 className="text-xl font-display font-bold text-white">{selectedProject.name}</h2>
                          <DataModeBadge isDemo={selectedProject.is_demo} />
                        </div>
                        <p className="text-xs text-slate-400 mt-1">{selectedProject.description || 'Cloud project unit'}</p>
                      </div>
                      <StatusBadge status={selectedProject.status} />
                    </div>

                    {selectedProject.status === 'protected' && (
                      <div className="p-3 rounded-2xl bg-violet-500/15 border border-violet-400/45 text-xs text-violet-100 space-y-1">
                        <div className="flex items-center gap-1.5 font-semibold text-violet-200">
                          <ShieldAlert className="w-4 h-4 text-rose-400" />
                          <span>PROTECTED MODE ACTIVE</span>
                        </div>
                        <p className="text-[11px] text-slate-300">{selectedProject.protected_reason}</p>
                      </div>
                    )}

                    {/* Utilization Bar */}
                    <div className="p-3.5 rounded-2xl bg-slate-950/70 border border-slate-800/80 space-y-2">
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-slate-400">Budget Consumption</span>
                        <span className="font-mono font-semibold text-cyan-300">
                          {selectedProject.telemetry?.percentageConsumed ?? 0}%
                        </span>
                      </div>
                      <div className="h-2.5 rounded-full bg-slate-800 overflow-hidden">
                        <div
                          className={`h-full rounded-full transition-all duration-500 ${
                            selectedProject.status === 'protected'
                              ? 'bg-gradient-to-r from-violet-500 to-rose-500'
                              : (selectedProject.telemetry?.percentageConsumed || 0) >= 100
                                ? 'bg-rose-500'
                                : (selectedProject.telemetry?.percentageConsumed || 0) >= 75
                                  ? 'bg-amber-400'
                                  : 'bg-gradient-to-r from-cyan-400 to-blue-500'
                          }`}
                          style={{ width: `${Math.min(100, selectedProject.telemetry?.percentageConsumed || 0)}%` }}
                        />
                      </div>
                      <div className="flex justify-between text-[11px] font-mono text-slate-300">
                        <span>Actual: ${selectedProject.telemetry?.actualSpend ?? 0}</span>
                        <span>Budget: ${selectedProject.monthly_budget}</span>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2.5 text-xs">
                      <div className="p-3 rounded-xl bg-slate-950/60 border border-slate-800/80">
                        <div className="text-slate-400 flex items-center gap-1">
                          <TrendingUp className="w-3.5 h-3.5 text-blue-400" /> Forecast
                        </div>
                        <div className="text-sm font-mono font-bold text-white mt-1">
                          ${selectedProject.telemetry?.forecastMonthlySpend ?? 0}
                        </div>
                      </div>
                      <div className="p-3 rounded-xl bg-slate-950/60 border border-slate-800/80">
                        <div className="text-slate-400 flex items-center gap-1">
                          <Activity className="w-3.5 h-3.5 text-emerald-400" /> Resources
                        </div>
                        <div className="text-sm font-mono font-bold text-white mt-1">
                          {selectedProject.telemetry?.runningResourceCount ?? 0} run /{' '}
                          {selectedProject.telemetry?.stoppedResourceCount ?? 0} stop
                        </div>
                      </div>
                    </div>

                    {/* Demo Spend Spike Controls */}
                    {selectedProject.is_demo && (
                      <div className="p-3 rounded-2xl bg-slate-950/60 border border-amber-400/25 space-y-2">
                        <div className="text-[11px] font-mono uppercase tracking-wider text-amber-300 flex items-center gap-1.5">
                          <Zap className="w-3.5 h-3.5" /> Demo Spend Threshold Simulator
                        </div>
                        <div className="grid grid-cols-4 gap-1.5">
                          {[75, 90, 100, 135].map((pct) => (
                            <button
                              key={pct}
                              type="button"
                              disabled={simBusy}
                              onClick={() => handleSimulateSpike(pct)}
                              className={`py-1.5 rounded-lg text-[11px] font-mono font-semibold border transition ${
                                pct > 130
                                  ? 'border-rose-500/40 bg-rose-500/15 text-rose-200 hover:bg-rose-500/25'
                                  : 'border-slate-700 bg-slate-900 text-slate-200 hover:border-cyan-400/50'
                              }`}
                            >
                              {pct}%
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>

                  <div className="space-y-2 pt-2">
                    <button
                      type="button"
                      onClick={() => navigate(`/projects/${selectedProject.id}`)}
                      className="w-full py-2.5 rounded-xl bg-gradient-to-r from-cyan-400 to-blue-500 text-slate-950 font-semibold text-xs flex items-center justify-center gap-2 hover:opacity-95 transition"
                    >
                      <Sparkles className="w-4 h-4" />
                      <span>Open Project Environment & AI</span>
                      <ArrowUpRight className="w-4 h-4" />
                    </button>

                    {selectedProject.status === 'protected' && (
                      <button
                        type="button"
                        onClick={() => navigate(`/projects/${selectedProject.id}?tab=restoration`)}
                        className="w-full py-2 rounded-xl border border-violet-400/50 bg-violet-500/15 text-violet-100 font-semibold text-xs flex items-center justify-center gap-2 hover:bg-violet-500/25 transition"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>Restore Project Workflow</span>
                      </button>
                    )}
                  </div>
                </>
              ) : (
                <div className="text-xs text-slate-400 text-center py-8">Select any 3D project node to inspect telemetry.</div>
              )}
            </div>

            {/* Project Quick Switcher */}
            <div className="glass-panel rounded-3xl p-4 space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-mono uppercase tracking-wider text-slate-400">Active Nodes</span>
                <button type="button" onClick={() => navigate('/projects')} className="text-cyan-400 hover:text-cyan-300">
                  Manage All
                </button>
              </div>
              <div className="space-y-1.5 max-h-40 overflow-y-auto pr-1">
                {projects.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setSelectedId(p.id)}
                    className={`w-full px-3 py-2 rounded-xl flex items-center justify-between text-xs border transition ${
                      p.id === selectedId
                        ? 'bg-cyan-500/15 border-cyan-400/50 text-white'
                        : 'bg-slate-950/50 border-slate-800/80 text-slate-300 hover:border-slate-700'
                    }`}
                  >
                    <span className="font-medium truncate">{p.name}</span>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="font-mono text-[11px] text-slate-400">
                        ${p.telemetry?.actualSpend ?? 0}/${p.monthly_budget}
                      </span>
                      <StatusBadge status={p.status} compact />
                    </div>
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>

        {/* Recent Alerts Strip */}
        <div className="glass-panel rounded-3xl p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-display font-semibold text-white flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-400" />
              <span>Recent Infrastructure & Budget Signals</span>
            </h3>
            <button type="button" onClick={() => navigate('/reports')} className="text-xs text-cyan-400 hover:underline">
              View Audit & Reports
            </button>
          </div>
          <div className="grid md:grid-cols-3 gap-3">
            {(overview?.recentNotifications || []).slice(0, 3).map((n) => (
              <div key={n.id} className="p-3.5 rounded-2xl bg-slate-950/60 border border-slate-800/80 space-y-1">
                <div className="text-xs font-semibold text-white">{n.title}</div>
                <p className="text-[11px] text-slate-400 line-clamp-2">{n.description}</p>
              </div>
            ))}
          </div>
        </div>
      </div>
    </AppShell>
  );
}

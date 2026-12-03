import React, { useEffect, useState, useCallback } from 'react';
import { useParams, useSearchParams, useNavigate } from 'react-router-dom';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ReferenceLine,
} from 'recharts';
import {
  ArrowLeft,
  ShieldAlert,
  Sparkles,
  TrendingUp,
  Cpu,
  Lock,
  RotateCcw,
  History,
  CheckCircle2,
  XCircle,
  AlertTriangle,
} from 'lucide-react';
import { AppShell } from '../components/layout/AppShell.jsx';
import { StatusBadge, DataModeBadge } from '../components/common/StatusBadge.jsx';
import { ProjectAiChatPanel } from '../components/projects/ProjectAiChatPanel.jsx';
import { ProjectRestorationPanel } from '../components/projects/ProjectRestorationPanel.jsx';
import { api } from '../services/api.js';

export function ProjectEnvironmentPage() {
  const { id } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();

  const initialTab = searchParams.get('tab') || 'financials';
  const [tab, setTab] = useState(initialTab);
  const [detail, setDetail] = useState(null);
  const [costs, setCosts] = useState(null);
  const [forecast, setForecast] = useState(null);
  const [protection, setProtection] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [actionBanner, setActionBanner] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [aiBusy, setAiBusy] = useState(false);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const qs = startDate || endDate ? `?${new URLSearchParams({ ...(startDate ? { startDate } : {}), ...(endDate ? { endDate } : {}) })}` : '';
      const [projData, costData, fcData, protData] = await Promise.all([
        api.getProject(id),
        api.getCosts(id, qs),
        api.getForecast(id),
        api.getProtection(id),
      ]);
      setDetail(projData);
      setCosts(costData);
      setForecast(fcData.forecast);
      setProtection(protData);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [id, startDate, endDate]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const switchTab = (next) => {
    setTab(next);
    setSearchParams({ tab: next });
  };

  const handleRunOptimisation = async () => {
    setAiBusy(true);
    setActionBanner('');
    try {
      const res = await api.runProjectOptimisation(id);
      setActionBanner(res.executiveSummary || 'Optimisation scan complete.');
      await loadAll();
    } catch (err) {
      setError(err.message);
    } finally {
      setAiBusy(false);
    }
  };

  const handleFindingDecision = async (findingId, status) => {
    try {
      await api.updateFindingStatus(id, findingId, status);
      await loadAll();
    } catch (err) {
      setError(err.message);
    }
  };

  const handleUpdatePolicy = async (mode) => {
    try {
      await api.updateProtection(id, {
        protectionMode: mode,
        thresholdPercentage: Number(protection?.policy?.threshold_percentage || 130),
      });
      setActionBanner(`Budget Guard mode updated to ${mode.toUpperCase()}.`);
      await loadAll();
    } catch (err) {
      setError(err.message);
    }
  };

  const handleEvaluateGuard = async () => {
    try {
      const res = await api.evaluateProtection(id);
      setActionBanner(
        res.triggered
          ? `Budget Guard triggered: ${res.executedActions?.length || 0} executed, ${res.pendingActions?.length || 0} pending approval.`
          : res.message || 'Spend has not exceeded protection threshold.'
      );
      await loadAll();
    } catch (err) {
      setError(err.message);
    }
  };

  const handleApproveShutdown = async () => {
    try {
      const res = await api.approveProtection(id, { reason: 'Operator approved Budget Guard protection plan' });
      setActionBanner(`Protected Mode activated. ${res.results?.length || 0} eligible compute resource(s) stopped.`);
      await loadAll();
    } catch (err) {
      setError(err.message);
    }
  };

  if (loading && !detail) {
    return (
      <AppShell>
        <div className="glass-panel rounded-3xl p-10 text-center text-sm font-mono text-cyan-300">
          Loading Project Environment...
        </div>
      </AppShell>
    );
  }

  const project = detail?.project;
  const telemetry = project?.telemetry;

  return (
    <AppShell>
      <div className="space-y-4">
        {/* Top Breadcrumb & Project Header */}
        <div className="glass-panel rounded-3xl p-5 flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <button
              type="button"
              onClick={() => navigate('/command')}
              className="inline-flex items-center gap-1.5 text-xs text-slate-400 hover:text-cyan-300 transition"
            >
              <ArrowLeft className="w-3.5 h-3.5" /> Back to 3D Command Centre
            </button>
            <div className="flex items-center gap-2.5 flex-wrap">
              <h1 className="text-2xl sm:text-3xl font-display font-bold text-white">{project?.name}</h1>
              <StatusBadge status={project?.status} />
              <DataModeBadge isDemo={project?.is_demo} />
            </div>
            <p className="text-xs text-slate-400">{project?.description}</p>
          </div>

          <div className="flex flex-wrap gap-3 text-xs">
            <div className="px-4 py-2 rounded-2xl bg-slate-950/70 border border-slate-800">
              <div className="text-slate-400 font-mono text-[10px]">BUDGET</div>
              <div className="text-lg font-display font-bold text-white">${project?.monthly_budget}</div>
            </div>
            <div className="px-4 py-2 rounded-2xl bg-slate-950/70 border border-slate-800">
              <div className="text-slate-400 font-mono text-[10px]">ACTUAL MTD</div>
              <div className="text-lg font-display font-bold text-cyan-300">${telemetry?.actualSpend ?? 0}</div>
            </div>
            <div className="px-4 py-2 rounded-2xl bg-slate-950/70 border border-slate-800">
              <div className="text-slate-400 font-mono text-[10px]">FORECAST</div>
              <div className="text-lg font-display font-bold text-blue-300">${forecast?.forecastMonthlySpend ?? 0}</div>
            </div>
          </div>
        </div>

        {/* Dramatic Protected Mode Banner */}
        {project?.status === 'protected' && (
          <div className="glass-panel rounded-3xl p-5 border-rose-500/50 neon-glow-red bg-gradient-to-r from-rose-950/45 via-slate-950/90 to-violet-950/45 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-2xl bg-rose-500/20 border border-rose-400/50 flex items-center justify-center">
                  <ShieldAlert className="w-5 h-5 text-rose-400" />
                </div>
                <div>
                  <h2 className="text-lg font-display font-bold text-rose-200">
                    PROTECTED MODE ACTIVE — {telemetry?.percentageConsumed}% OF BUDGET CONSUMED
                  </h2>
                  <p className="text-xs text-slate-200">{project.protected_reason}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => switchTab('restoration')}
                className="px-4 py-2 rounded-full bg-gradient-to-r from-amber-400 to-rose-400 text-slate-950 font-semibold text-xs flex items-center gap-1.5"
              >
                <RotateCcw className="w-4 h-4" />
                <span>Restore Project</span>
              </button>
            </div>
            <div className="grid sm:grid-cols-3 gap-3 text-xs">
              <div className="p-3 rounded-xl bg-slate-950/70 border border-rose-500/30">
                <span className="text-slate-400">Stopped Non-Critical Compute:</span>{' '}
                <strong className="text-rose-300 font-mono">
                  {(detail?.resources || [])
                    .filter((r) => r.lifecycle_status === 'stopped')
                    .map((r) => r.resource_identifier)
                    .join(', ') || 'None'}
                </strong>
              </div>
              <div className="p-3 rounded-xl bg-slate-950/70 border border-emerald-500/30">
                <span className="text-slate-400">Protected Databases / Shared:</span>{' '}
                <strong className="text-emerald-300 font-mono">
                  {(detail?.resources || [])
                    .filter((r) => r.criticality === 'production-critical' || r.criticality === 'shared' || r.resource_type === 'RDS')
                    .map((r) => r.resource_identifier)
                    .join(', ') || 'None'}
                </strong>
              </div>
              <div className="p-3 rounded-xl bg-slate-950/70 border border-slate-800">
                <span className="text-slate-400">Last Action:</span>{' '}
                <strong className="text-slate-200 font-mono">
                  {project.protected_at ? new Date(project.protected_at).toLocaleString() : 'Recorded'}
                </strong>
              </div>
            </div>
          </div>
        )}

        {error && <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/40 text-xs text-rose-200">{error}</div>}
        {actionBanner && (
          <div className="p-3 rounded-xl bg-cyan-500/15 border border-cyan-400/40 text-xs text-cyan-100">{actionBanner}</div>
        )}

        {/* Tab Bar */}
        <div className="flex flex-wrap gap-2">
          {[
            { id: 'financials', label: 'Financial Intelligence', icon: TrendingUp },
            { id: 'resources', label: 'Resources & Optimisation', icon: Cpu },
            { id: 'ai', label: 'Project AI Assistant', icon: Sparkles },
            { id: 'protection', label: 'Budget Guard', icon: Lock },
            { id: 'restoration', label: 'Service Restoration', icon: RotateCcw },
            { id: 'history', label: 'Budget History', icon: History },
          ].map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => switchTab(t.id)}
                className={`px-4 py-2 rounded-full text-xs font-semibold flex items-center gap-1.5 border transition ${
                  tab === t.id
                    ? 'bg-cyan-500/20 border-cyan-400/50 text-cyan-200'
                    : 'glass-panel border-slate-800 text-slate-300 hover:text-white'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>

        {/* TAB 1: FINANCIAL INTELLIGENCE */}
        {tab === 'financials' && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3 text-xs">
              {[
                { label: 'Remaining Budget', val: `$${telemetry?.remainingBudget ?? 0}`, color: 'text-emerald-300' },
                { label: 'Consumed', val: `${telemetry?.percentageConsumed ?? 0}%`, color: 'text-cyan-300' },
                { label: 'Daily Average', val: `$${forecast?.dailyAverageSpend ?? 0}/d`, color: 'text-white' },
                { label: 'Forecast Month', val: `$${forecast?.forecastMonthlySpend ?? 0}`, color: 'text-blue-300' },
                { label: 'Exhaustion Date', val: forecast?.estimatedExhaustionDate || 'Safe', color: 'text-amber-300' },
                { label: 'Unallocated Spend', val: `$${costs?.unallocatedSpending ?? 0}`, color: 'text-rose-300' },
              ].map((m) => (
                <div key={m.label} className="glass-panel rounded-2xl p-3.5">
                  <div className="text-[10px] font-mono uppercase text-slate-400">{m.label}</div>
                  <div className={`text-lg font-display font-bold mt-1 ${m.color}`}>{m.val}</div>
                </div>
              ))}
            </div>

            <div className="glass-panel rounded-2xl p-3 flex flex-wrap items-center justify-between gap-3 text-xs">
              <div className="text-slate-300">
                Date Filter (Actual vs Forecast clearly separated):
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="date"
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  className="px-2.5 py-1.5 rounded-lg bg-slate-950 border border-slate-800 text-white"
                />
                <span className="text-slate-500">to</span>
                <input
                  type="date"
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                  className="px-2.5 py-1.5 rounded-lg bg-slate-950 border border-slate-800 text-white"
                />
                {(startDate || endDate) && (
                  <button
                    type="button"
                    onClick={() => {
                      setStartDate('');
                      setEndDate('');
                    }}
                    className="text-cyan-400 hover:underline"
                  >
                    Reset
                  </button>
                )}
              </div>
            </div>

            <div className="grid lg:grid-cols-12 gap-4">
              <div className="lg:col-span-7 glass-panel rounded-3xl p-5 space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-display font-bold text-white">Cumulative Actual vs Forecast Trajectory</h3>
                  <span className="text-[11px] font-mono text-slate-400">Budget: ${project?.monthly_budget} | Guard: 130%</span>
                </div>
                <div className="h-72">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={forecast?.projectionCurve || []}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                      <XAxis dataKey="day" stroke="#64748b" fontSize={11} />
                      <YAxis stroke="#64748b" fontSize={11} />
                      <Tooltip
                        contentStyle={{ backgroundColor: '#070d1f', borderColor: '#1e293b', borderRadius: 12, fontSize: 12 }}
                      />
                      <ReferenceLine y={project?.monthly_budget} stroke="#f59e0b" strokeDasharray="4 4" />
                      <ReferenceLine y={(project?.monthly_budget || 0) * 1.3} stroke="#f43f5e" strokeDasharray="4 4" />
                      <Area type="monotone" dataKey="actualCumulative" name="Actual Spend ($)" stroke="#22d3ee" fill="#22d3ee33" />
                      <Area
                        type="monotone"
                        dataKey="forecastCumulative"
                        name="Forecast Trajectory ($)"
                        stroke="#a78bfa"
                        fill="#a78bfa22"
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              </div>

              <div className="lg:col-span-5 glass-panel rounded-3xl p-5 space-y-3">
                <h3 className="text-sm font-display font-bold text-white">AWS Service Breakdown</h3>
                <div className="h-72">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={costs?.serviceBreakdown || []}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                      <XAxis dataKey="service" stroke="#64748b" fontSize={10} />
                      <YAxis stroke="#64748b" fontSize={11} />
                      <Tooltip
                        contentStyle={{ backgroundColor: '#070d1f', borderColor: '#1e293b', borderRadius: 12, fontSize: 12 }}
                      />
                      <Bar dataKey="cost" name="Spend ($)" fill="#38bdf8" radius={[8, 8, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* TAB 2: RESOURCES & OPTIMISATION */}
        {tab === 'resources' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-base font-display font-bold text-white">
                Discovered Resources ({detail?.resources?.length || 0})
              </h3>
              <button
                type="button"
                disabled={aiBusy}
                onClick={handleRunOptimisation}
                className="px-4 py-2 rounded-full bg-gradient-to-r from-violet-500 to-cyan-400 text-slate-950 font-semibold text-xs flex items-center gap-1.5"
              >
                <Sparkles className="w-4 h-4" />
                <span>{aiBusy ? 'Scanning with Gemini...' : 'Run Forgotten Resource & Gemini Scan'}</span>
              </button>
            </div>

            <div className="grid md:grid-cols-2 gap-3">
              {(detail?.resources || []).map((r) => (
                <div key={r.id} className="glass-panel rounded-2xl p-4 space-y-2 text-xs">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="font-semibold text-white">
                        {r.resource_name || r.resource_identifier}{' '}
                        <span className="font-mono text-cyan-300">({r.resource_identifier})</span>
                      </div>
                      <div className="text-[11px] text-slate-400">
                        {r.resource_type} · {r.region} · Criticality: <strong className="text-slate-200">{r.criticality}</strong>
                      </div>
                    </div>
                    <span
                      className={`px-2 py-0.5 rounded-full font-mono text-[10px] border ${
                        r.lifecycle_status === 'stopped'
                          ? 'bg-rose-500/15 border-rose-400/40 text-rose-200'
                          : r.lifecycle_status === 'unattached'
                            ? 'bg-amber-500/15 border-amber-400/40 text-amber-200'
                            : 'bg-emerald-500/15 border-emerald-400/40 text-emerald-200'
                      }`}
                    >
                      {r.lifecycle_status}
                    </span>
                  </div>
                  <div className="flex justify-between text-[11px] font-mono text-slate-300 pt-1 border-t border-slate-800/80">
                    <span>Est. Cost: ${r.estimated_monthly_cost}/mo</span>
                    <span>
                      {r.utilization_metrics?.avgCpuPercent !== undefined
                        ? `Avg CPU: ${r.utilization_metrics.avgCpuPercent}%`
                        : r.utilization_metrics?.instanceType || 'Telemetry Active'}
                    </span>
                  </div>
                </div>
              ))}
            </div>

            <h3 className="text-base font-display font-bold text-white pt-2">
              Optimisation Recommendations ({detail?.findings?.length || 0})
            </h3>
            <div className="space-y-3">
              {(detail?.findings || []).map((f) => (
                <div key={f.id} className="glass-panel rounded-3xl p-5 space-y-3 text-xs">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-mono text-cyan-300 font-semibold">{f.resource_identifier}</span>
                        <span className="px-2 py-0.5 rounded-full bg-slate-900 border border-slate-700 text-[10px] font-mono">
                          {f.finding_type}
                        </span>
                        <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-400/40 text-emerald-200 font-mono">
                          Save ~${f.estimated_savings}/mo
                        </span>
                        <span className="px-2 py-0.5 rounded-full bg-slate-900 border border-slate-700 text-slate-300 font-mono">
                          Risk: {f.risk_level} | Status: {f.status}
                        </span>
                      </div>
                      <p className="text-sm font-semibold text-white mt-1.5">{f.problem_summary || f.recommendation}</p>
                    </div>

                    {f.status === 'open' && (
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => handleFindingDecision(f.id, 'approved')}
                          className="px-3 py-1.5 rounded-xl bg-emerald-500/20 border border-emerald-400/40 text-emerald-200 flex items-center gap-1"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" /> Approve
                        </button>
                        <button
                          type="button"
                          onClick={() => handleFindingDecision(f.id, 'dismissed')}
                          className="px-3 py-1.5 rounded-xl bg-slate-900 border border-slate-700 text-slate-300 flex items-center gap-1"
                        >
                          <XCircle className="w-3.5 h-3.5" /> Dismiss
                        </button>
                      </div>
                    )}
                  </div>

                  <div className="grid md:grid-cols-3 gap-3 text-[11px]">
                    <div className="p-3 rounded-xl bg-slate-950/70 border border-slate-800">
                      <div className="font-mono text-slate-400 mb-1">EVIDENCE</div>
                      <pre className="text-slate-300 whitespace-pre-wrap">{JSON.stringify(f.evidence, null, 2)}</pre>
                    </div>
                    <div className="p-3 rounded-xl bg-slate-950/70 border border-slate-800">
                      <div className="font-mono text-slate-400 mb-1">RECOMMENDED STEPS</div>
                      <ul className="list-disc pl-4 space-y-0.5 text-slate-300">
                        {(Array.isArray(f.implementation_steps) ? f.implementation_steps : [f.recommendation]).map((s, i) => (
                          <li key={i}>{s}</li>
                        ))}
                      </ul>
                    </div>
                    <div className="p-3 rounded-xl bg-slate-950/70 border border-slate-800">
                      <div className="font-mono text-slate-400 mb-1">POTENTIAL RISKS & APPROVAL</div>
                      <p className="text-slate-300">{f.potential_risks || 'Verify workload dependencies before execution.'}</p>
                      <p className="text-amber-300 mt-1">Approval required: {f.requires_approval ? 'Yes' : 'No'}</p>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* TAB 3: AI ASSISTANT */}
        {tab === 'ai' && <ProjectAiChatPanel projectId={id} projectName={project?.name} />}

        {/* TAB 4: BUDGET GUARD */}
        {tab === 'protection' && (
          <div className="space-y-4">
            <div className="p-3.5 rounded-2xl bg-amber-500/10 border border-amber-400/35 text-xs text-amber-100 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
              <span>{protection?.disclaimer}</span>
            </div>

            <div className="glass-panel rounded-3xl p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-base font-display font-bold text-white">Intelligent Budget Guard Mode</h3>
                  <p className="text-xs text-slate-400">
                    Threshold: {protection?.policy?.threshold_percentage || 130}% (strictly greater than triggers protection)
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  {['monitor', 'assisted', 'autonomous'].map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => handleUpdatePolicy(m)}
                      className={`px-3.5 py-2 rounded-xl text-xs font-semibold border capitalize ${
                        protection?.policy?.protection_mode === m
                          ? 'bg-cyan-500/20 border-cyan-400 text-cyan-200'
                          : 'bg-slate-950/70 border-slate-800 text-slate-400'
                      }`}
                    >
                      {m} mode
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex flex-wrap gap-2 pt-2">
                <button
                  type="button"
                  onClick={handleEvaluateGuard}
                  className="px-4 py-2 rounded-xl bg-cyan-500/20 border border-cyan-400/40 text-cyan-200 text-xs font-semibold"
                >
                  Evaluate Budget Guard Now
                </button>
                <button
                  type="button"
                  onClick={handleApproveShutdown}
                  className="px-4 py-2 rounded-xl bg-rose-500/20 border border-rose-400/40 text-rose-200 text-xs font-semibold"
                >
                  Approve & Stop Eligible Non-Critical Compute
                </button>
              </div>
            </div>

            <div className="glass-panel rounded-3xl p-5 space-y-2">
              <h3 className="text-sm font-display font-bold text-white">Resource Protection Classification</h3>
              <div className="space-y-2">
                {(protection?.resources || []).map((r) => (
                  <div
                    key={r.id}
                    className="p-3 rounded-2xl bg-slate-950/70 border border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs"
                  >
                    <div>
                      <span className="font-mono text-cyan-300 font-semibold">{r.resource_identifier}</span>{' '}
                      <span className="text-slate-400">({r.resource_type} · {r.lifecycle_status})</span>
                    </div>
                    <span
                      className={`px-2.5 py-0.5 rounded-full text-[11px] font-mono ${
                        r.eligibility?.eligible
                          ? 'bg-amber-500/15 border border-amber-400/40 text-amber-200'
                          : 'bg-emerald-500/15 border border-emerald-400/40 text-emerald-200'
                      }`}
                    >
                      {r.eligibility?.eligible ? 'Eligible Reversible Compute' : `Protected: ${r.eligibility?.reason}`}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* TAB 5: RESTORATION */}
        {tab === 'restoration' && <ProjectRestorationPanel projectId={id} onRestored={loadAll} />}

        {/* TAB 6: BUDGET HISTORY */}
        {tab === 'history' && (
          <div className="glass-panel rounded-3xl p-5 space-y-3">
            <h3 className="text-sm font-display font-bold text-white">Budget Revision & Exception History</h3>
            {(detail?.budgetHistory || []).length === 0 ? (
              <p className="text-xs text-slate-400">No budget revisions recorded yet.</p>
            ) : (
              <div className="space-y-2">
                {detail.budgetHistory.map((h) => (
                  <div key={h.id} className="p-3 rounded-2xl bg-slate-950/70 border border-slate-800 flex flex-wrap justify-between gap-2 text-xs">
                    <div>
                      <span className="font-mono text-slate-400">${h.old_budget}</span> →{' '}
                      <span className="font-mono font-bold text-cyan-300">${h.new_budget}</span>
                      {h.is_temporary_exception && (
                        <span className="ml-2 px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-300 text-[10px]">
                          Temporary Exception
                        </span>
                      )}
                      <div className="text-slate-300 mt-1">{h.reason}</div>
                    </div>
                    <div className="text-[11px] font-mono text-slate-500">{new Date(h.created_at).toLocaleString()}</div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </AppShell>
  );
}

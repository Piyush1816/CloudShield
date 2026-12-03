import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import { Plus, Trash2, ArrowUpRight, Shield, DollarSign, Edit3 } from 'lucide-react';
import { AppShell } from '../components/layout/AppShell.jsx';
import { StatusBadge, DataModeBadge } from '../components/common/StatusBadge.jsx';
import { api } from '../services/api.js';

export function ProjectsPage() {
  const navigate = useNavigate();
  const [projects, setProjects] = useState([]);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [error, setError] = useState('');

  const [form, setForm] = useState({
    name: '',
    description: '',
    monthlyBudget: 100,
    environment: 'production',
    criticality: 'medium',
    protectionMode: 'assisted',
    protectionThreshold: 130,
  });

  const load = async () => {
    setLoading(true);
    try {
      const data = await api.listProjects();
      setProjects(data.projects || []);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const openCreate = () => {
    setEditing(null);
    setForm({
      name: '',
      description: '',
      monthlyBudget: 100,
      environment: 'production',
      criticality: 'medium',
      protectionMode: 'assisted',
      protectionThreshold: 130,
    });
    setModalOpen(true);
  };

  const openEdit = (p) => {
    setEditing(p);
    setForm({
      name: p.name,
      description: p.description || '',
      monthlyBudget: p.monthly_budget,
      environment: p.environment,
      criticality: p.criticality,
      protectionMode: p.protection_mode,
      protectionThreshold: p.protection_threshold,
    });
    setModalOpen(true);
  };

  const handleSave = async (e) => {
    e.preventDefault();
    setError('');
    try {
      const payload = {
        ...form,
        monthlyBudget: Number(form.monthlyBudget),
        protectionThreshold: Number(form.protectionThreshold),
      };
      if (editing) {
        await api.updateProject(editing.id, payload);
      } else {
        await api.createProject(payload);
      }
      setModalOpen(false);
      await load();
    } catch (err) {
      setError(err.message);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    try {
      await api.deleteProject(deleteTarget.id);
      setDeleteTarget(null);
      await load();
    } catch (err) {
      setError(err.message);
    }
  };

  return (
    <AppShell>
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl sm:text-3xl font-display font-bold text-white">Cloud Projects & Budgets</h1>
            <p className="text-xs text-slate-400 mt-1">
              Manage isolated project environments, monthly budgets, criticality tiers, and protection policies.
            </p>
          </div>
          <button
            type="button"
            onClick={openCreate}
            className="px-4 py-2.5 rounded-full bg-gradient-to-r from-cyan-400 to-blue-500 text-slate-950 font-semibold text-xs flex items-center gap-2 shadow-[0_0_20px_rgba(34,211,238,0.3)]"
          >
            <Plus className="w-4 h-4" />
            <span>New Project</span>
          </button>
        </div>

        {error && <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/40 text-xs text-rose-200">{error}</div>}

        {loading ? (
          <div className="glass-panel rounded-3xl p-10 text-center text-sm text-cyan-300 font-mono">Loading project grid...</div>
        ) : (
          <div className="grid md:grid-cols-2 xl:grid-cols-3 gap-4">
            {projects.map((p, idx) => (
              <motion.div
                key={p.id}
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: idx * 0.04 }}
                className={`glass-panel glass-panel-hover rounded-3xl p-5 flex flex-col justify-between space-y-4 ${
                  p.status === 'protected' ? 'border-violet-400/50 neon-glow-violet' : ''
                }`}
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <h3 className="text-lg font-display font-bold text-white">{p.name}</h3>
                        <DataModeBadge isDemo={p.is_demo} />
                      </div>
                      <p className="text-xs text-slate-400 mt-1 line-clamp-2">{p.description || 'No description'}</p>
                    </div>
                    <StatusBadge status={p.status} />
                  </div>

                  <div className="flex flex-wrap gap-1.5 text-[11px] font-mono">
                    <span className="px-2 py-0.5 rounded-md bg-slate-900 border border-slate-800 text-slate-300">
                      env:{p.environment}
                    </span>
                    <span className="px-2 py-0.5 rounded-md bg-slate-900 border border-slate-800 text-slate-300">
                      crit:{p.criticality}
                    </span>
                    <span className="px-2 py-0.5 rounded-md bg-slate-900 border border-slate-800 text-cyan-300">
                      guard:{p.protection_mode} ({p.protection_threshold}%)
                    </span>
                  </div>

                  <div className="p-3 rounded-2xl bg-slate-950/70 border border-slate-800/90 space-y-2">
                    <div className="flex justify-between text-xs">
                      <span className="text-slate-400">Actual / Monthly Budget</span>
                      <span className="font-mono font-bold text-white">
                        ${p.telemetry?.actualSpend ?? 0} / ${p.monthly_budget}
                      </span>
                    </div>
                    <div className="h-2 rounded-full bg-slate-800 overflow-hidden">
                      <div
                        className={`h-full rounded-full ${
                          p.status === 'protected'
                            ? 'bg-gradient-to-r from-violet-500 to-rose-500'
                            : (p.telemetry?.percentageConsumed || 0) >= 100
                              ? 'bg-rose-500'
                              : (p.telemetry?.percentageConsumed || 0) >= 75
                                ? 'bg-amber-400'
                                : 'bg-cyan-400'
                        }`}
                        style={{ width: `${Math.min(100, p.telemetry?.percentageConsumed || 0)}%` }}
                      />
                    </div>
                    <div className="flex justify-between text-[11px] font-mono text-slate-400">
                      <span>{p.telemetry?.percentageConsumed ?? 0}% consumed</span>
                      <span>Forecast: ${p.telemetry?.forecastMonthlySpend ?? 0}</span>
                    </div>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-800/70">
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => openEdit(p)}
                      className="p-2 rounded-xl bg-slate-900/80 border border-slate-800 text-slate-300 hover:text-cyan-300 transition"
                      title="Edit project"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeleteTarget(p)}
                      className="p-2 rounded-xl bg-slate-900/80 border border-slate-800 text-slate-300 hover:text-rose-400 transition"
                      title="Delete project"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => navigate(`/projects/${p.id}`)}
                    className="px-3.5 py-2 rounded-xl bg-cyan-500/15 border border-cyan-400/40 text-cyan-200 text-xs font-semibold flex items-center gap-1.5 hover:bg-cyan-500/25 transition"
                  >
                    <span>Enter Environment</span>
                    <ArrowUpRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </motion.div>
            ))}
          </div>
        )}

        {/* Create / Edit Modal */}
        {modalOpen && (
          <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4">
            <div className="w-full max-w-lg glass-panel rounded-3xl p-6 border-cyan-400/35 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-lg font-display font-bold text-white flex items-center gap-2">
                  <Shield className="w-5 h-5 text-cyan-400" />
                  <span>{editing ? `Edit ${editing.name}` : 'Create Cloud Project'}</span>
                </h2>
                <button type="button" onClick={() => setModalOpen(false)} className="text-xs text-slate-400 hover:text-white">
                  Close
                </button>
              </div>

              <form onSubmit={handleSave} className="space-y-3.5 text-xs">
                <div>
                  <label className="text-slate-300 block mb-1">Project Name</label>
                  <input
                    required
                    value={form.name}
                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                    className="w-full px-3.5 py-2 rounded-xl bg-slate-950/80 border border-slate-800 text-white focus:border-cyan-400 outline-none"
                    placeholder="e.g. Payment Gateway"
                  />
                </div>
                <div>
                  <label className="text-slate-300 block mb-1">Description</label>
                  <textarea
                    rows={2}
                    value={form.description}
                    onChange={(e) => setForm({ ...form, description: e.target.value })}
                    className="w-full px-3.5 py-2 rounded-xl bg-slate-950/80 border border-slate-800 text-white focus:border-cyan-400 outline-none"
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="text-slate-300 block mb-1 flex items-center gap-1">
                      <DollarSign className="w-3.5 h-3.5 text-cyan-400" /> Monthly Budget (USD)
                    </label>
                    <input
                      type="number"
                      min="1"
                      step="0.01"
                      required
                      value={form.monthlyBudget}
                      onChange={(e) => setForm({ ...form, monthlyBudget: e.target.value })}
                      className="w-full px-3.5 py-2 rounded-xl bg-slate-950/80 border border-slate-800 text-white focus:border-cyan-400 outline-none"
                    />
                  </div>
                  <div>
                    <label className="text-slate-300 block mb-1">Protection Threshold (%)</label>
                    <input
                      type="number"
                      min="100"
                      max="500"
                      required
                      value={form.protectionThreshold}
                      onChange={(e) => setForm({ ...form, protectionThreshold: e.target.value })}
                      className="w-full px-3.5 py-2 rounded-xl bg-slate-950/80 border border-slate-800 text-white focus:border-cyan-400 outline-none"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-3 gap-3">
                  <div>
                    <label className="text-slate-300 block mb-1">Environment</label>
                    <select
                      value={form.environment}
                      onChange={(e) => setForm({ ...form, environment: e.target.value })}
                      className="w-full px-2.5 py-2 rounded-xl bg-slate-950/80 border border-slate-800 text-white"
                    >
                      <option value="production">production</option>
                      <option value="staging">staging</option>
                      <option value="development">development</option>
                      <option value="sandbox">sandbox</option>
                    </select>
                  </div>
                  <div>
                    <label className="text-slate-300 block mb-1">Criticality</label>
                    <select
                      value={form.criticality}
                      onChange={(e) => setForm({ ...form, criticality: e.target.value })}
                      className="w-full px-2.5 py-2 rounded-xl bg-slate-950/80 border border-slate-800 text-white"
                    >
                      <option value="low">low</option>
                      <option value="medium">medium</option>
                      <option value="high">high</option>
                      <option value="mission-critical">mission-critical</option>
                    </select>
                  </div>
                  <div>
                    <label className="text-slate-300 block mb-1">Guard Mode</label>
                    <select
                      value={form.protectionMode}
                      onChange={(e) => setForm({ ...form, protectionMode: e.target.value })}
                      className="w-full px-2.5 py-2 rounded-xl bg-slate-950/80 border border-slate-800 text-white"
                    >
                      <option value="monitor">monitor</option>
                      <option value="assisted">assisted</option>
                      <option value="autonomous">autonomous</option>
                    </select>
                  </div>
                </div>

                <div className="flex justify-end gap-2 pt-3">
                  <button
                    type="button"
                    onClick={() => setModalOpen(false)}
                    className="px-4 py-2 rounded-xl border border-slate-700 text-slate-300"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="px-5 py-2 rounded-xl bg-cyan-400 text-slate-950 font-semibold"
                  >
                    {editing ? 'Save Changes' : 'Create Project'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* Delete Confirmation Modal */}
        {deleteTarget && (
          <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4">
            <div className="w-full max-w-md glass-panel rounded-3xl p-6 border-rose-500/40 space-y-4">
              <h3 className="text-lg font-display font-bold text-white">Confirm Project Deletion</h3>
              <p className="text-xs text-slate-300">
                Are you sure you want to delete <strong>{deleteTarget.name}</strong>? Associated budgets, alerts, and
                conversation records will be permanently removed.
              </p>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setDeleteTarget(null)}
                  className="px-4 py-2 rounded-xl border border-slate-700 text-xs text-slate-300"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleDelete}
                  className="px-4 py-2 rounded-xl bg-rose-500 text-white text-xs font-semibold"
                >
                  Delete Project
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </AppShell>
  );
}

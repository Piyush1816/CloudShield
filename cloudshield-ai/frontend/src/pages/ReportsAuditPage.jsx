import React, { useEffect, useState } from 'react';
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend } from 'recharts';
import { FileBarChart2, Download, Shield, Bell } from 'lucide-react';
import { AppShell } from '../components/layout/AppShell.jsx';
import { useAuth } from '../contexts/AuthContext.jsx';
import { api } from '../services/api.js';

export function ReportsAuditPage() {
  const { user, refreshSession } = useAuth();
  const [comparison, setComparison] = useState([]);
  const [auditLogs, setAuditLogs] = useState([]);
  const [prefs, setPrefs] = useState(user?.notification_preferences || {});
  const [savedMsg, setSavedMsg] = useState('');

  useEffect(() => {
    Promise.all([api.getProjectComparison(), api.getAuditLogs()])
      .then(([comp, aud]) => {
        setComparison(comp.comparison || []);
        setAuditLogs(aud.auditLogs || []);
      })
      .catch(() => {});
  }, []);

  const handleDownloadCsv = async () => {
    const csvText = await api.exportCsv();
    const blob = new Blob([csvText], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'cloudshield-monthly-report.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  const togglePref = async (key) => {
    const next = { ...prefs, [key]: !prefs[key] };
    setPrefs(next);
    await api.updateProfile({ notificationPreferences: next });
    await refreshSession();
    setSavedMsg('Notification preferences updated.');
    setTimeout(() => setSavedMsg(''), 2000);
  };

  return (
    <AppShell>
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl sm:text-3xl font-display font-bold text-white flex items-center gap-2.5">
              <FileBarChart2 className="w-7 h-7 text-cyan-400" />
              <span>Reports, Preferences & Immutable Audit Trail</span>
            </h1>
            <p className="text-xs text-slate-400 mt-1">
              Cross-project financial comparison, CSV export, notification preferences, and complete action audit logs.
            </p>
          </div>
          <button
            type="button"
            onClick={handleDownloadCsv}
            className="px-4 py-2.5 rounded-full bg-gradient-to-r from-cyan-400 to-blue-500 text-slate-950 font-semibold text-xs flex items-center gap-2"
          >
            <Download className="w-4 h-4" />
            <span>Export CSV Report</span>
          </button>
        </div>

        <div className="grid lg:grid-cols-12 gap-4">
          <div className="lg:col-span-8 glass-panel rounded-3xl p-5 space-y-3">
            <h2 className="text-sm font-display font-bold text-white">Cross-Project Budget vs Actual vs Forecast</h2>
            <div className="h-72">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={comparison}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                  <XAxis dataKey="name" stroke="#64748b" fontSize={11} />
                  <YAxis stroke="#64748b" fontSize={11} />
                  <Tooltip contentStyle={{ backgroundColor: '#070d1f', borderColor: '#1e293b', borderRadius: 12, fontSize: 12 }} />
                  <Legend />
                  <Bar dataKey="budget" name="Monthly Budget ($)" fill="#3b82f6" radius={[6, 6, 0, 0]} />
                  <Bar dataKey="actual" name="Actual Spend ($)" fill="#22d3ee" radius={[6, 6, 0, 0]} />
                  <Bar dataKey="forecast" name="Forecast ($)" fill="#a78bfa" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="lg:col-span-4 glass-panel rounded-3xl p-5 space-y-3">
            <h2 className="text-sm font-display font-bold text-white flex items-center gap-2">
              <Bell className="w-4 h-4 text-cyan-400" />
              <span>Notification Preferences</span>
            </h2>
            {savedMsg && <div className="text-xs text-emerald-300">{savedMsg}</div>}
            <div className="space-y-2 text-xs">
              {[
                ['budgetWarnings', 'Budget Warning Thresholds (50/75/90%)'],
                ['criticalAlerts', 'Critical Exhaustion & >120% Alerts'],
                ['optimizationFindings', 'Forgotten Resource & Gemini Findings'],
                ['protectionActions', 'Budget Guard Protection Executions'],
                ['restorationUpdates', 'Service Restoration Status Updates'],
                ['awsErrors', 'AWS Connection & Sync Errors'],
              ].map(([k, label]) => (
                <label key={k} className="flex items-center justify-between p-2.5 rounded-xl bg-slate-950/70 border border-slate-800 cursor-pointer">
                  <span className="text-slate-300">{label}</span>
                  <input type="checkbox" checked={Boolean(prefs[k])} onChange={() => togglePref(k)} />
                </label>
              ))}
            </div>
          </div>
        </div>

        {/* Audit Logs */}
        <div className="glass-panel rounded-3xl p-5 space-y-3">
          <h2 className="text-sm font-display font-bold text-white flex items-center gap-2">
            <Shield className="w-4 h-4 text-violet-400" />
            <span>Infrastructure & Financial Audit Trail</span>
          </h2>
          <div className="space-y-2 max-h-96 overflow-y-auto pr-1">
            {auditLogs.map((log) => (
              <div
                key={log.id}
                className="p-3 rounded-2xl bg-slate-950/70 border border-slate-800 flex flex-wrap items-start justify-between gap-2 text-xs"
              >
                <div className="space-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-mono font-semibold text-cyan-300">{log.action}</span>
                    {log.project_name && <span className="text-white font-medium">· {log.project_name}</span>}
                    {log.is_demo && (
                      <span className="px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-300 text-[10px] font-mono">DEMO</span>
                    )}
                  </div>
                  <div className="text-[11px] font-mono text-slate-400 break-all">{JSON.stringify(log.details)}</div>
                </div>
                <div className="text-[11px] font-mono text-slate-500 shrink-0">
                  {new Date(log.created_at).toLocaleString()}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </AppShell>
  );
}

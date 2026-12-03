import React, { useEffect, useState } from 'react';
import { CloudCog, ShieldCheck, RefreshCw, Copy, Check, AlertTriangle, Zap } from 'lucide-react';
import { AppShell } from '../components/layout/AppShell.jsx';
import { DataModeBadge } from '../components/common/StatusBadge.jsx';
import { api } from '../services/api.js';

export function AwsIntegrationPage() {
  const [wizard, setWizard] = useState(null);
  const [connections, setConnections] = useState([]);
  const [projects, setProjects] = useState([]);
  const [copiedKey, setCopiedKey] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);

  const [form, setForm] = useState({
    accountIdentifier: '',
    accountAlias: 'Production AWS',
    roleArn: '',
    externalIdReference: '',
    region: 'us-east-1',
    permissionsScope: 'read_only',
    validateLive: true,
  });

  const [simProjectId, setSimProjectId] = useState('');
  const [simPct, setSimPct] = useState(135);

  const loadAll = async () => {
    try {
      const [wiz, conns, projs] = await Promise.all([api.getAwsOnboarding(), api.listAwsConnections(), api.listProjects()]);
      setWizard(wiz);
      setConnections(conns.connections || []);
      const demoProjs = (projs.projects || []).filter((p) => p.is_demo);
      setProjects(demoProjs);
      if (!simProjectId && demoProjs[0]) setSimProjectId(demoProjs[0].id);
      setForm((f) => ({ ...f, externalIdReference: f.externalIdReference || wiz.externalId }));
    } catch (err) {
      setError(err.message);
    }
  };

  useEffect(() => {
    loadAll();
  }, []);

  const copyJson = (key, obj) => {
    navigator.clipboard?.writeText(JSON.stringify(obj, null, 2));
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(''), 1800);
  };

  const handleConnect = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const res = await api.connectAws(form);
      setNotice(
        res.connection.connection_status === 'connected'
          ? `Connected & validated AWS Account ${res.connection.account_identifier} via STS AssumeRole.`
          : `Connection saved (${res.connection.connection_status}). ${res.connection.last_error || ''}`
      );
      await loadAll();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleSync = async (connId) => {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const res = await api.syncAws(connId);
      setNotice(res.message || `Synced ${res.resourcesDiscovered} resources and ${res.costRecordsImported} cost records.`);
      await loadAll();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleSimulate = async (e) => {
    e.preventDefault();
    if (!simProjectId) return;
    setBusy(true);
    setError('');
    try {
      const res = await api.simulateDemoSpend({ projectId: simProjectId, targetPercentage: Number(simPct) });
      setNotice(
        `DEMO SIMULATION: Updated spend to $${res.newTotalSpend} (${res.evaluation?.percentageConsumed}%). ${
          res.guardResult?.triggered ? 'Budget Guard triggered!' : ''
        }`
      );
      await loadAll();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <AppShell>
      <div className="space-y-5">
        <div>
          <h1 className="text-2xl sm:text-3xl font-display font-bold text-white flex items-center gap-2.5">
            <CloudCog className="w-7 h-7 text-cyan-400" />
            <span>AWS Cross-Account Bridge & Telemetry Sync</span>
          </h1>
          <p className="text-xs text-slate-400 mt-1">
            Establish zero-secret IAM Role AssumeRole connectivity. CloudShield never asks for or stores permanent IAM user keys.
          </p>
        </div>

        {wizard?.disclaimer && (
          <div className="p-3.5 rounded-2xl bg-amber-500/10 border border-amber-400/35 text-xs text-amber-100 flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
            <span>{wizard.disclaimer}</span>
          </div>
        )}

        {error && <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/40 text-xs text-rose-200">{error}</div>}
        {notice && <div className="p-3 rounded-xl bg-cyan-500/15 border border-cyan-400/40 text-xs text-cyan-100">{notice}</div>}

        {/* Existing Connections */}
        <div className="glass-panel rounded-3xl p-5 space-y-3">
          <h2 className="text-base font-display font-bold text-white">Connected Accounts & Sync History</h2>
          <div className="space-y-2.5">
            {connections.map((c) => (
              <div
                key={c.id}
                className="p-4 rounded-2xl bg-slate-950/70 border border-slate-800 flex flex-wrap items-center justify-between gap-3 text-xs"
              >
                <div className="space-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-semibold text-white">{c.account_alias}</span>
                    <span className="font-mono text-cyan-300">({c.account_identifier})</span>
                    <DataModeBadge isDemo={c.is_demo} />
                    <span className="px-2 py-0.5 rounded-full bg-slate-900 border border-slate-700 font-mono text-[10px]">
                      {c.permissions_scope} · {c.connection_status}
                    </span>
                  </div>
                  <div className="text-[11px] font-mono text-slate-400">
                    Role: {c.role_arn} · Region: {c.region} · Last Sync:{' '}
                    {c.last_sync_at ? new Date(c.last_sync_at).toLocaleString() : 'Never'}
                  </div>
                  {c.last_error && <div className="text-[11px] text-rose-300">Error: {c.last_error}</div>}
                </div>

                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleSync(c.id)}
                  className="px-4 py-2 rounded-xl bg-cyan-500/15 border border-cyan-400/40 text-cyan-200 font-semibold flex items-center gap-1.5 hover:bg-cyan-500/25"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${busy ? 'animate-spin' : ''}`} />
                  <span>Sync Now</span>
                </button>
              </div>
            ))}
          </div>
        </div>

        {/* IAM Onboarding Wizard + Connect Form */}
        <div className="grid lg:grid-cols-12 gap-4">
          <div className="lg:col-span-7 glass-panel rounded-3xl p-5 space-y-4">
            <h2 className="text-base font-display font-bold text-white flex items-center gap-2">
              <ShieldCheck className="w-5 h-5 text-emerald-400" />
              <span>Least-Privilege IAM Role Templates</span>
            </h2>
            <p className="text-xs text-slate-400">
              Create an IAM Role in your AWS account with External ID <code className="text-cyan-300">{wizard?.externalId}</code>,
              attaching the Read-Only Monitoring Policy (and optionally the tag-scoped Protection Policy).
            </p>

            {[
              { key: 'trust', title: '1. IAM Trust Relationship Policy', data: wizard?.trustPolicy },
              { key: 'read', title: '2. Read-Only Discovery & Cost Explorer Policy', data: wizard?.readOnlyMonitoringPolicy },
              { key: 'protect', title: '3. Optional Scoped Reversible Compute Protection Policy', data: wizard?.optionalProtectionPolicy },
            ].map(
              (blk) =>
                blk.data && (
                  <div key={blk.key} className="rounded-2xl bg-slate-950/80 border border-slate-800 p-3 space-y-2">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-slate-200">{blk.title}</span>
                      <button
                        type="button"
                        onClick={() => copyJson(blk.key, blk.data)}
                        className="text-cyan-400 hover:text-cyan-200 flex items-center gap-1 text-[11px]"
                      >
                        {copiedKey === blk.key ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                        <span>{copiedKey === blk.key ? 'Copied' : 'Copy JSON'}</span>
                      </button>
                    </div>
                    <pre className="text-[11px] font-mono text-slate-300 max-h-40 overflow-y-auto">
                      {JSON.stringify(blk.data, null, 2)}
                    </pre>
                  </div>
                )
            )}
          </div>

          <div className="lg:col-span-5 space-y-4">
            <form onSubmit={handleConnect} className="glass-panel rounded-3xl p-5 space-y-3 text-xs">
              <h2 className="text-base font-display font-bold text-white">Connect Live AWS Account</h2>
              <div>
                <label className="text-slate-300 block mb-1">12-Digit AWS Account ID</label>
                <input
                  required
                  pattern="\d{12}"
                  placeholder="123456789012"
                  value={form.accountIdentifier}
                  onChange={(e) => setForm({ ...form, accountIdentifier: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-white"
                />
              </div>
              <div>
                <label className="text-slate-300 block mb-1">Account Alias</label>
                <input
                  required
                  value={form.accountAlias}
                  onChange={(e) => setForm({ ...form, accountAlias: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-white"
                />
              </div>
              <div>
                <label className="text-slate-300 block mb-1">IAM Role ARN</label>
                <input
                  required
                  placeholder="arn:aws:iam::123456789012:role/CloudShieldRole"
                  value={form.roleArn}
                  onChange={(e) => setForm({ ...form, roleArn: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-white font-mono"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-slate-300 block mb-1">Region</label>
                  <input
                    required
                    value={form.region}
                    onChange={(e) => setForm({ ...form, region: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-white"
                  />
                </div>
                <div>
                  <label className="text-slate-300 block mb-1">Permissions Scope</label>
                  <select
                    value={form.permissionsScope}
                    onChange={(e) => setForm({ ...form, permissionsScope: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-white"
                  >
                    <option value="read_only">read_only</option>
                    <option value="read_and_protect">read_and_protect</option>
                  </select>
                </div>
              </div>
              <label className="flex items-center gap-2 text-slate-300 cursor-pointer pt-1">
                <input
                  type="checkbox"
                  checked={form.validateLive}
                  onChange={(e) => setForm({ ...form, validateLive: e.target.checked })}
                />
                <span>Validate immediately via AWS STS AssumeRole</span>
              </label>

              <button
                type="submit"
                disabled={busy}
                className="w-full py-2.5 rounded-xl bg-gradient-to-r from-cyan-400 to-blue-500 text-slate-950 font-semibold"
              >
                Save & Validate IAM Connection
              </button>
            </form>

            {/* Demo Threshold Simulator */}
            {projects.length > 0 && (
              <form onSubmit={handleSimulate} className="glass-panel rounded-3xl p-5 space-y-3 border-amber-400/30 text-xs">
                <h3 className="text-sm font-display font-bold text-amber-300 flex items-center gap-2">
                  <Zap className="w-4 h-4" />
                  <span>Demo Threshold & Spike Simulator</span>
                </h3>
                <select
                  value={simProjectId}
                  onChange={(e) => setSimProjectId(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-white"
                >
                  {projects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} (Budget: ${p.monthly_budget})
                    </option>
                  ))}
                </select>
                <div className="flex items-center gap-2">
                  <label className="text-slate-300">Target Utilization %:</label>
                  <input
                    type="number"
                    min="50"
                    max="250"
                    value={simPct}
                    onChange={(e) => setSimPct(e.target.value)}
                    className="w-24 px-3 py-1.5 rounded-xl bg-slate-950 border border-slate-800 text-white font-mono"
                  />
                </div>
                <button
                  type="submit"
                  disabled={busy}
                  className="w-full py-2 rounded-xl bg-amber-400/20 border border-amber-400/50 text-amber-200 font-semibold"
                >
                  Simulate Spend Threshold (Demo)
                </button>
              </form>
            )}
          </div>
        </div>
      </div>
    </AppShell>
  );
}

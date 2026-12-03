import React, { useState, useEffect } from 'react';
import { RotateCcw, ShieldCheck, AlertCircle, Sparkles, CheckCircle2 } from 'lucide-react';
import { api } from '../../services/api.js';

export function ProjectRestorationPanel({ projectId, onRestored }) {
  const [estimate, setEstimate] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  const [reviseBudget, setReviseBudget] = useState(false);
  const [newBudget, setNewBudget] = useState('');
  const [reason, setReason] = useState('Approved restoration after cost review');
  const [isTemporary, setIsTemporary] = useState(false);
  const [applyOpt, setApplyOpt] = useState(true);

  const loadEstimate = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await api.estimateRestore(projectId);
      setEstimate(res.estimate);
      setNewBudget(String(res.estimate?.recommendedBudget || res.estimate?.originalBudget || ''));
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadEstimate();
  }, [projectId]);

  const handleRestoreApprove = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    setSuccessMsg('');
    try {
      const payload = {
        newBudget: reviseBudget ? Number(newBudget) : null,
        budgetRevisionReason: reviseBudget ? reason : '',
        isTemporaryException: reviseBudget ? isTemporary : false,
        applyOptimisationFirst: applyOpt,
      };
      const res = await api.approveRestore(projectId, payload);
      setSuccessMsg(
        `Restored ${res.restoredResources?.length || 0} resource(s). Project status: ${res.projectStatus}. Budget: $${res.effectiveBudget}.`
      );
      await loadEstimate();
      onRestored?.();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  if (loading) {
    return <div className="glass-panel rounded-3xl p-8 text-xs font-mono text-cyan-300">Calculating dependency-ordered restoration estimate...</div>;
  }

  return (
    <div className="space-y-4">
      {error && <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/40 text-xs text-rose-200">{error}</div>}
      {successMsg && (
        <div className="p-3.5 rounded-xl bg-emerald-500/15 border border-emerald-400/40 text-xs text-emerald-200 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{successMsg}</span>
        </div>
      )}

      {estimate && (
        <>
          <div className="p-3.5 rounded-2xl bg-amber-500/10 border border-amber-400/35 text-xs text-amber-100 flex items-start gap-2.5">
            <AlertCircle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
            <span>{estimate.disclaimer}</span>
          </div>

          <div className="grid md:grid-cols-4 gap-3">
            <div className="glass-panel rounded-2xl p-4">
              <div className="text-[11px] font-mono text-slate-400">Original Budget</div>
              <div className="text-xl font-display font-bold text-white mt-1">${estimate.originalBudget}</div>
            </div>
            <div className="glass-panel rounded-2xl p-4">
              <div className="text-[11px] font-mono text-slate-400">Actual Spend MTD</div>
              <div className="text-xl font-display font-bold text-rose-300 mt-1">${estimate.actualSpend}</div>
            </div>
            <div className="glass-panel rounded-2xl p-4">
              <div className="text-[11px] font-mono text-slate-400">Projected Post-Restore</div>
              <div className="text-xl font-display font-bold text-amber-300 mt-1">${estimate.projectedTotalMonthlySpend}</div>
            </div>
            <div className="glass-panel rounded-2xl p-4">
              <div className="text-[11px] font-mono text-slate-400">Recommended Budget</div>
              <div className="text-xl font-display font-bold text-cyan-300 mt-1">${estimate.recommendedBudget}</div>
            </div>
          </div>

          {/* Stopped Resources in Dependency Order */}
          <div className="glass-panel rounded-3xl p-5 space-y-3">
            <h3 className="text-sm font-display font-bold text-white">
              Stopped Resources Awaiting Controlled Restoration ({estimate.stoppedResources.length})
            </h3>
            {estimate.stoppedResources.length === 0 ? (
              <p className="text-xs text-slate-400">No stopped resources currently require restoration.</p>
            ) : (
              <div className="space-y-2">
                {estimate.stoppedResources.map((r) => (
                  <div
                    key={r.resourceIdentifier}
                    className="p-3 rounded-2xl bg-slate-950/70 border border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs"
                  >
                    <div className="flex items-center gap-3">
                      <span className="w-6 h-6 rounded-full bg-violet-500/20 border border-violet-400/40 text-violet-200 font-mono flex items-center justify-center">
                        {r.order}
                      </span>
                      <div>
                        <div className="font-semibold text-white">
                          {r.resourceName} <span className="font-mono text-cyan-300">({r.resourceIdentifier})</span>
                        </div>
                        <div className="text-[11px] text-slate-400">
                          {r.resourceType} · {r.region} · Current: {r.currentState}
                        </div>
                      </div>
                    </div>
                    <div className="font-mono text-amber-300">~${r.estimatedMonthlyCost}/mo run-rate</div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Optimisation Before Restoration */}
          {estimate.optimisationOptions?.length > 0 && (
            <div className="glass-panel rounded-3xl p-5 space-y-2 border-emerald-400/30">
              <div className="flex items-center gap-2 text-sm font-display font-bold text-emerald-300">
                <Sparkles className="w-4 h-4" />
                <span>
                  Optimisation Savings Available (${estimate.potentialOptimisationSavings}/mo) — Optimised Projected Spend: $
                  {estimate.optimisedProjectedSpend}
                </span>
              </div>
              <p className="text-xs text-slate-300">
                {estimate.canRestoreWithinOriginalBudgetWithOptimisation
                  ? 'Applying these optimisations brings projected spend within your original budget without requiring a budget increase.'
                  : 'Applying these optimisations reduces the required budget revision.'}
              </p>
              <ul className="space-y-1.5 pt-1">
                {estimate.optimisationOptions.map((o, idx) => (
                  <li key={idx} className="text-xs text-slate-300 bg-slate-950/60 px-3 py-2 rounded-xl border border-slate-800">
                    <span className="font-mono text-cyan-300">{o.resourceIdentifier}</span>: {o.recommendation} (Save ~$
                    {o.estimatedSavings}/mo)
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* Approval Form */}
          {estimate.stoppedResources.length > 0 && (
            <form onSubmit={handleRestoreApprove} className="glass-panel rounded-3xl p-5 space-y-4 border-cyan-400/30">
              <h3 className="text-sm font-display font-bold text-white flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-cyan-400" />
                <span>Explicit Restoration Approval & Budget Policy</span>
              </h3>

              <label className="flex items-center gap-2 text-xs text-slate-200 cursor-pointer">
                <input type="checkbox" checked={applyOpt} onChange={(e) => setApplyOpt(e.target.checked)} />
                <span>Include recommended optimisation plan with restoration</span>
              </label>

              <label className="flex items-center gap-2 text-xs text-slate-200 cursor-pointer">
                <input type="checkbox" checked={reviseBudget} onChange={(e) => setReviseBudget(e.target.checked)} />
                <span>Revise monthly budget or grant a documented temporary budget exception</span>
              </label>

              {reviseBudget && (
                <div className="grid sm:grid-cols-2 gap-3 p-3.5 rounded-2xl bg-slate-950/70 border border-slate-800 text-xs">
                  <div>
                    <label className="text-slate-300 block mb-1">Revised Monthly Budget (USD)</label>
                    <input
                      type="number"
                      min="1"
                      step="0.01"
                      required
                      value={newBudget}
                      onChange={(e) => setNewBudget(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-white"
                    />
                  </div>
                  <div>
                    <label className="text-slate-300 block mb-1">Revision / Exception Reason</label>
                    <input
                      type="text"
                      required
                      minLength={3}
                      value={reason}
                      onChange={(e) => setReason(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-white"
                    />
                  </div>
                  <label className="sm:col-span-2 flex items-center gap-2 text-slate-300 cursor-pointer">
                    <input type="checkbox" checked={isTemporary} onChange={(e) => setIsTemporary(e.target.checked)} />
                    <span>Mark as documented temporary budget exception</span>
                  </label>
                </div>
              )}

              <button
                type="submit"
                disabled={busy}
                className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-cyan-400 to-emerald-400 text-slate-950 font-semibold text-xs flex items-center gap-2 hover:opacity-95 transition disabled:opacity-60"
              >
                <RotateCcw className="w-4 h-4" />
                <span>{busy ? 'Restoring & Verifying State...' : 'Approve & Execute Controlled Restoration'}</span>
              </button>
            </form>
          )}
        </>
      )}
    </div>
  );
}

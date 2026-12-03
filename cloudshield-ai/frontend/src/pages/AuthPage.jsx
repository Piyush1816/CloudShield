import React, { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { motion } from 'framer-motion';
import { Shield, Zap, Lock, Mail, User, ArrowLeft } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext.jsx';

export function AuthPage() {
  const [params] = useSearchParams();
  const [mode, setMode] = useState(params.get('mode') === 'register' ? 'register' : 'login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [seedDemoProjects, setSeedDemoProjects] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const { login, register, launchDemo } = useAuth();
  const navigate = useNavigate();

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      if (mode === 'register') {
        await register({ name, email, password, seedDemoProjects });
      } else {
        await login(email, password);
      }
      navigate('/command');
    } catch (err) {
      setError(err.message || 'Authentication failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleDemo = async () => {
    setError('');
    setBusy(true);
    try {
      await launchDemo();
      navigate('/command');
    } catch (err) {
      setError(err.message || 'Demo initialization failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen hud-grid-bg flex items-center justify-center px-4 py-10">
      <motion.div
        initial={{ opacity: 0, y: 16 }}
        animate={{ opacity: 1, y: 0 }}
        className="w-full max-w-md glass-panel rounded-3xl p-7 border-cyan-400/25 space-y-6"
      >
        <div className="flex items-center justify-between">
          <button
            type="button"
            onClick={() => navigate('/')}
            className="inline-flex items-center gap-1.5 text-xs text-slate-400 hover:text-cyan-300 transition"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back</span>
          </button>
          <div className="flex items-center gap-2">
            <Shield className="w-5 h-5 text-cyan-400" />
            <span className="font-display font-bold text-white">CloudShield AI</span>
          </div>
        </div>

        <div className="flex rounded-xl bg-slate-950/80 p-1 border border-slate-800">
          <button
            type="button"
            onClick={() => setMode('login')}
            className={`flex-1 py-2 rounded-lg text-xs font-semibold transition ${
              mode === 'login' ? 'bg-cyan-500/20 text-cyan-200 border border-cyan-400/30' : 'text-slate-400'
            }`}
          >
            Sign In
          </button>
          <button
            type="button"
            onClick={() => setMode('register')}
            className={`flex-1 py-2 rounded-lg text-xs font-semibold transition ${
              mode === 'register' ? 'bg-cyan-500/20 text-cyan-200 border border-cyan-400/30' : 'text-slate-400'
            }`}
          >
            Create Account
          </button>
        </div>

        {error && (
          <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/40 text-xs text-rose-200">{error}</div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          {mode === 'register' && (
            <div className="space-y-1">
              <label className="text-xs text-slate-300">Full Name</label>
              <div className="relative">
                <User className="w-4 h-4 text-slate-500 absolute left-3.5 top-3" />
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Alex Rivera"
                  className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-slate-950/70 border border-slate-800 text-sm text-white focus:outline-none focus:border-cyan-400"
                />
              </div>
            </div>
          )}

          <div className="space-y-1">
            <label className="text-xs text-slate-300">Email Address</label>
            <div className="relative">
              <Mail className="w-4 h-4 text-slate-500 absolute left-3.5 top-3" />
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="commander@company.io"
                className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-slate-950/70 border border-slate-800 text-sm text-white focus:outline-none focus:border-cyan-400"
              />
            </div>
          </div>

          <div className="space-y-1">
            <label className="text-xs text-slate-300">Password</label>
            <div className="relative">
              <Lock className="w-4 h-4 text-slate-500 absolute left-3.5 top-3" />
              <input
                type="password"
                required
                minLength={8}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Minimum 8 characters"
                className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-slate-950/70 border border-slate-800 text-sm text-white focus:outline-none focus:border-cyan-400"
              />
            </div>
          </div>

          {mode === 'register' && (
            <label className="flex items-start gap-2.5 text-xs text-slate-300 cursor-pointer pt-1">
              <input
                type="checkbox"
                checked={seedDemoProjects}
                onChange={(e) => setSeedDemoProjects(e.target.checked)}
                className="mt-0.5 rounded border-slate-700 bg-slate-900 text-cyan-400"
              />
              <span>Include clearly labelled Demo Sandbox projects (EcoTrack, Project Alpha, Beta, Gamma)</span>
            </label>
          )}

          <button
            type="submit"
            disabled={busy}
            className="w-full py-2.5 rounded-xl bg-gradient-to-r from-cyan-400 to-blue-500 text-slate-950 font-semibold text-sm hover:opacity-95 transition disabled:opacity-60"
          >
            {busy ? 'Authenticating...' : mode === 'register' ? 'Create Command Account' : 'Enter Command Centre'}
          </button>
        </form>

        <div className="relative flex items-center py-1">
          <div className="flex-grow border-t border-slate-800" />
          <span className="px-3 text-[11px] font-mono uppercase text-slate-500">or instant sandbox</span>
          <div className="flex-grow border-t border-slate-800" />
        </div>

        <button
          type="button"
          onClick={handleDemo}
          disabled={busy}
          className="w-full py-2.5 rounded-xl border border-violet-400/40 bg-violet-500/15 text-violet-200 text-sm font-semibold flex items-center justify-center gap-2 hover:bg-violet-500/25 transition"
        >
          <Zap className="w-4 h-4 text-violet-300" />
          <span>Launch Interactive Demo Mode</span>
        </button>

        <p className="text-[11px] text-center text-slate-500">
          Sessions use httpOnly cookies and in-memory tokens — zero secrets stored in localStorage.
        </p>
      </motion.div>
    </div>
  );
}

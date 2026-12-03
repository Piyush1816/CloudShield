import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import {
  Shield,
  Sparkles,
  Activity,
  Cpu,
  Lock,
  RotateCcw,
  Network,
  ChevronDown,
  ArrowRight,
  Zap,
  Database,
  CheckCircle2,
} from 'lucide-react';
import { CloudCommandScene } from '../components/3d/CloudCommandScene.jsx';
import { useAuth } from '../contexts/AuthContext.jsx';

const HERO_DEMO_NODES = [
  { id: 'eco', name: 'EcoTrack', status: 'healthy', monthly_budget: 50, telemetry: { actualSpend: 32, percentageConsumed: 64, resourceCount: 3 } },
  { id: 'alpha', name: 'Project Alpha', status: 'protected', monthly_budget: 30, telemetry: { actualSpend: 39, percentageConsumed: 130, resourceCount: 3 } },
  { id: 'beta', name: 'Project Beta', status: 'healthy', monthly_budget: 100, telemetry: { actualSpend: 41, percentageConsumed: 41, resourceCount: 2 } },
  { id: 'gamma', name: 'Project Gamma', status: 'warning', monthly_budget: 25, telemetry: { actualSpend: 20, percentageConsumed: 80, resourceCount: 2 } },
];

const FAQS = [
  {
    q: 'Does CloudShield AI require permanent AWS IAM access keys?',
    a: 'Never. CloudShield uses temporary AWS STS AssumeRole credentials with an External ID and strictly separates read-only discovery permissions from optional reversible compute-protection permissions.',
  },
  {
    q: 'Will Budget Guard ever delete my RDS databases or EBS storage?',
    a: 'No. Databases, persistent storage volumes, shared infrastructure, and production-critical tagged resources are protected by policy invariants and are never automatically stopped or terminated.',
  },
  {
    q: 'How does the 130% protection threshold work?',
    a: 'Projects emit deterministic warnings at 50%, 75%, 90%, 100%, and 120%. Only when actual expenditure strictly exceeds 130% (configurable) does Budget Guard investigate and act per your Monitor, Assisted, or Autonomous policy.',
  },
  {
    q: 'Can I test every workflow without connecting a live AWS account?',
    a: 'Yes. Demo Mode provisions four realistic simulated projects (EcoTrack, Project Alpha in Protected Mode, Project Beta, and Project Gamma) where you can simulate spending spikes, consult Gemini AI, trigger protection, revise budgets, and restore services.',
  },
];

export function LandingPage() {
  const navigate = useNavigate();
  const { user, launchDemo } = useAuth();
  const [selectedHeroNode, setSelectedHeroNode] = useState('alpha');
  const [openFaq, setOpenFaq] = useState(0);
  const [demoLoading, setDemoLoading] = useState(false);

  const handleExploreDemo = async () => {
    setDemoLoading(true);
    try {
      await launchDemo();
      navigate('/command');
    } finally {
      setDemoLoading(false);
    }
  };

  return (
    <div className="min-h-screen hud-grid-bg text-slate-100">
      {/* Top Navbar */}
      <header className="max-w-7xl mx-auto px-5 py-5 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-cyan-400 via-blue-500 to-violet-600 flex items-center justify-center shadow-[0_0_24px_rgba(34,211,238,0.45)]">
            <Shield className="w-5 h-5 text-slate-950" />
          </div>
          <div>
            <span className="font-display font-bold text-lg tracking-tight text-white">
              CloudShield <span className="text-cyan-400">AI</span>
            </span>
          </div>
        </div>

        <div className="flex items-center gap-3">
          {user ? (
            <button
              type="button"
              onClick={() => navigate('/command')}
              className="px-4 py-2 rounded-full bg-cyan-500 text-slate-950 text-sm font-semibold hover:bg-cyan-400 transition"
            >
              Open Command Centre
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={() => navigate('/auth')}
                className="px-4 py-2 rounded-full border border-slate-700 text-sm text-slate-200 hover:border-cyan-400/50 transition"
              >
                Sign In
              </button>
              <button
                type="button"
                onClick={handleExploreDemo}
                disabled={demoLoading}
                className="px-4 py-2 rounded-full bg-gradient-to-r from-cyan-400 to-blue-500 text-slate-950 text-sm font-semibold hover:opacity-95 transition shadow-[0_0_22px_rgba(34,211,238,0.35)]"
              >
                {demoLoading ? 'Launching...' : 'Explore Demo'}
              </button>
            </>
          )}
        </div>
      </header>

      {/* Hero Section */}
      <section className="max-w-7xl mx-auto px-5 pt-6 pb-16 grid lg:grid-cols-12 gap-10 items-center">
        <motion.div
          initial={{ opacity: 0, y: 18 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5 }}
          className="lg:col-span-6 space-y-6"
        >
          <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full glass-panel border-cyan-400/30 text-xs font-mono text-cyan-300">
            <Sparkles className="w-3.5 h-3.5" />
            <span>AUTONOMOUS AWS FINOPS & BUDGET GUARD</span>
          </div>

          <h1 className="text-4xl sm:text-6xl font-display font-bold tracking-tight leading-[1.06] text-white">
            Your Cloud.{' '}
            <span className="bg-gradient-to-r from-cyan-300 via-blue-400 to-violet-400 bg-clip-text text-transparent">
              Under Control.
            </span>
          </h1>

          <p className="text-base sm:text-lg text-slate-300 max-w-xl leading-relaxed">
            Monitor Every Project. Predict Every Expense. Optimise Every Resource. Protect Your Infrastructure.
            CloudShield AI maps real AWS billing to individual projects, runs scoped Gemini FinOps assistants, and
            halts runaway non-critical compute before surprise bills escalate.
          </p>

          <div className="flex flex-wrap gap-3 pt-2">
            <button
              type="button"
              onClick={() => navigate('/auth?mode=register')}
              className="inline-flex items-center gap-2 px-6 py-3 rounded-full bg-gradient-to-r from-cyan-400 via-blue-500 to-violet-500 text-slate-950 font-semibold text-sm hover:opacity-95 transition shadow-[0_0_28px_rgba(34,211,238,0.4)]"
            >
              <span>Get Started</span>
              <ArrowRight className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={handleExploreDemo}
              disabled={demoLoading}
              className="inline-flex items-center gap-2 px-6 py-3 rounded-full glass-panel border-cyan-400/40 text-cyan-200 font-semibold text-sm hover:bg-cyan-500/10 transition"
            >
              <Zap className="w-4 h-4 text-cyan-400" />
              <span>{demoLoading ? 'Initializing Demo Sandbox...' : 'Explore Demo'}</span>
            </button>
          </div>

          <div className="grid grid-cols-3 gap-4 pt-4 border-t border-slate-800/80 max-w-lg">
            <div>
              <div className="text-2xl font-display font-bold text-cyan-300">130%</div>
              <div className="text-xs text-slate-400">Policy Guard Threshold</div>
            </div>
            <div>
              <div className="text-2xl font-display font-bold text-violet-300">STS Role</div>
              <div className="text-xs text-slate-400">Zero Permanent Keys</div>
            </div>
            <div>
              <div className="text-2xl font-display font-bold text-emerald-300">Gemini</div>
              <div className="text-xs text-slate-400">Scoped Project AI</div>
            </div>
          </div>
        </motion.div>

        <motion.div
          initial={{ opacity: 0, scale: 0.97 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ duration: 0.6 }}
          className="lg:col-span-6 h-[440px] glass-panel rounded-3xl p-2 border-cyan-400/25 neon-glow-cyan"
        >
          <CloudCommandScene
            projects={HERO_DEMO_NODES}
            selectedProjectId={selectedHeroNode}
            onSelectProject={setSelectedHeroNode}
            totalSpend={132}
            totalBudget={205}
            compact
          />
        </motion.div>
      </section>

      {/* Problem & Solution Grid */}
      <section className="max-w-7xl mx-auto px-5 py-14 space-y-12">
        <div className="text-center max-w-2xl mx-auto space-y-3">
          <span className="text-xs font-mono uppercase tracking-widest text-cyan-400">Why CloudShield AI</span>
          <h2 className="text-3xl font-display font-bold text-white">End Unexpected Cloud Spending Forever</h2>
          <p className="text-sm text-slate-400">
            Traditional billing consoles alert you days after a forgotten EC2 fleet or runaway script drains your runway.
            CloudShield turns passive cost charts into an active project-level defense system.
          </p>
        </div>

        <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-5">
          {[
            {
              icon: Activity,
              title: 'Project-Wise Budget Engine',
              desc: 'Allocate isolated monthly budgets per microservice or team with deterministic 50%, 75%, 90%, 100%, 120%, and 130% threshold tracking.',
              color: 'text-cyan-400',
            },
            {
              icon: Sparkles,
              title: 'Gemini Project AI Assistants',
              desc: 'Every project gets an isolated Gemini-powered FinOps analyst grounded strictly in that project’s real costs, CloudWatch metrics, and actions.',
              color: 'text-violet-400',
            },
            {
              icon: Cpu,
              title: 'Forgotten Resource Detection',
              desc: 'Multi-signal evidence flags idle EC2 nodes, unattached EBS volumes, idle NAT gateways, and missing attribution tags without false positives.',
              color: 'text-emerald-400',
            },
            {
              icon: Lock,
              title: 'Intelligent Budget Guard',
              desc: 'Monitor, Assisted, or Autonomous protection modes stop only reversible non-critical compute while strictly protecting databases and storage.',
              color: 'text-amber-400',
            },
            {
              icon: RotateCcw,
              title: 'Controlled Service Restoration',
              desc: 'Preview restart costs, apply optimisations first, optionally revise budgets or grant temporary exceptions, and restart in dependency order.',
              color: 'text-blue-400',
            },
            {
              icon: Network,
              title: 'Cross-Project Blast Radius',
              desc: 'Graph analysis maps shared load balancers, databases, and cross-project dependencies before any shutdown or recovery action executes.',
              color: 'text-rose-400',
            },
          ].map((card) => {
            const Icon = card.icon;
            return (
              <div key={card.title} className="glass-panel glass-panel-hover rounded-2xl p-6 space-y-3">
                <div className={`w-10 h-10 rounded-xl bg-slate-900/90 border border-slate-800 flex items-center justify-center ${card.color}`}>
                  <Icon className="w-5 h-5" />
                </div>
                <h3 className="text-lg font-display font-semibold text-white">{card.title}</h3>
                <p className="text-sm text-slate-400 leading-relaxed">{card.desc}</p>
              </div>
            );
          })}
        </div>
      </section>

      {/* Architecture Strip */}
      <section className="max-w-7xl mx-auto px-5 py-12">
        <div className="glass-panel rounded-3xl p-8 grid md:grid-cols-4 gap-6 items-center">
          <div className="md:col-span-1 space-y-2">
            <span className="text-xs font-mono uppercase tracking-wider text-violet-300">Architecture</span>
            <h3 className="text-2xl font-display font-bold text-white">Production Stack</h3>
            <p className="text-xs text-slate-400">Built for reliability, strict data isolation, and zero credential exposure.</p>
          </div>
          <div className="md:col-span-3 grid sm:grid-cols-3 gap-4">
            {[
              { icon: Database, title: 'Neon PostgreSQL', sub: 'Transactional audit trails, budgets & AI history' },
              { icon: Shield, title: 'AWS SDK v3 + STS', sub: 'Cost Explorer, CloudWatch, EC2 & AssumeRole' },
              { icon: CheckCircle2, title: 'Backend Gemini AI', sub: 'Server-side @google/genai with deterministic math' },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <div key={item.title} className="p-4 rounded-2xl bg-slate-950/60 border border-slate-800/90 space-y-1.5">
                  <Icon className="w-5 h-5 text-cyan-400" />
                  <div className="text-sm font-semibold text-white">{item.title}</div>
                  <div className="text-xs text-slate-400">{item.sub}</div>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* FAQ */}
      <section className="max-w-4xl mx-auto px-5 py-12 space-y-6">
        <h2 className="text-2xl font-display font-bold text-center text-white">Frequently Asked Questions</h2>
        <div className="space-y-3">
          {FAQS.map((item, idx) => (
            <div key={item.q} className="glass-panel rounded-2xl overflow-hidden">
              <button
                type="button"
                onClick={() => setOpenFaq(openFaq === idx ? -1 : idx)}
                className="w-full px-5 py-4 flex items-center justify-between text-left"
              >
                <span className="text-sm font-semibold text-white">{item.q}</span>
                <ChevronDown className={`w-4 h-4 text-cyan-400 transition-transform ${openFaq === idx ? 'rotate-180' : ''}`} />
              </button>
              {openFaq === idx && <div className="px-5 pb-4 text-sm text-slate-300 leading-relaxed">{item.a}</div>}
            </div>
          ))}
        </div>
      </section>

      {/* Footer */}
      <footer className="max-w-7xl mx-auto px-5 py-8 border-t border-slate-800/70 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-slate-500">
        <div>CloudShield AI — Futuristic Cloud Financial Intelligence & Protection Platform</div>
        <div>Demo data is simulated; live AWS telemetry requires IAM AssumeRole configuration.</div>
      </footer>
    </div>
  );
}

import React, { useState, useEffect } from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import {
  Shield,
  Orbit,
  Layers,
  CloudCog,
  Network,
  FileBarChart2,
  Bell,
  LogOut,
  Check,
  Database,
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext.jsx';
import { api } from '../../services/api.js';
import { DataModeBadge } from '../common/StatusBadge.jsx';

export function FloatingCommandDock({ dbStatus }) {
  const { user, isDemoUser, logout } = useAuth();
  const navigate = useNavigate();
  const [notifications, setNotifications] = useState([]);
  const [notifOpen, setNotifOpen] = useState(false);

  useEffect(() => {
    if (!user) return;
    api
      .getNotifications()
      .then((d) => setNotifications(d.notifications || []))
      .catch(() => {});
  }, [user]);

  const unreadCount = notifications.filter((n) => !n.read_status).length;

  const handleMarkRead = async (id) => {
    try {
      await api.markNotificationRead(id);
      setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, read_status: true } : n)));
    } catch {
      // ignore
    }
  };

  const navItems = [
    { to: '/command', label: 'Command', icon: Orbit },
    { to: '/projects', label: 'Projects', icon: Layers },
    { to: '/aws', label: 'AWS Bridge', icon: CloudCog },
    { to: '/blast-radius', label: 'Blast Radius', icon: Network },
    { to: '/reports', label: 'Reports & Audit', icon: FileBarChart2 },
  ];

  return (
    <>
      {/* Top Compact Status Strip */}
      <header className="sticky top-0 z-40 px-4 pt-3 pb-2 pointer-events-none">
        <div className="max-w-[1440px] mx-auto flex items-center justify-between gap-3 pointer-events-auto">
          <button
            type="button"
            onClick={() => navigate('/command')}
            className="glass-panel px-3.5 py-2 rounded-full flex items-center gap-2.5 hover:border-cyan-400/50 transition"
          >
            <div className="w-7 h-7 rounded-full bg-gradient-to-br from-cyan-400 to-violet-500 flex items-center justify-center shadow-[0_0_16px_rgba(34,211,238,0.5)]">
              <Shield className="w-4 h-4 text-slate-950" />
            </div>
            <div className="text-left">
              <div className="text-sm font-display font-bold tracking-tight text-white leading-none">
                CloudShield <span className="text-cyan-400">AI</span>
              </div>
              <div className="text-[10px] font-mono text-slate-400 hidden sm:block">FinOps Command</div>
            </div>
          </button>

          {/* Center Floating Nav Pills (Desktop) */}
          <nav className="hidden lg:flex items-center gap-1 glass-panel px-2 py-1.5 rounded-full">
            {navItems.map((item) => {
              const Icon = item.icon;
              return (
                <NavLink
                  key={item.to}
                  to={item.to}
                  className={({ isActive }) =>
                    `flex items-center gap-2 px-3.5 py-1.5 rounded-full text-xs font-medium transition ${
                      isActive
                        ? 'bg-cyan-500/20 text-cyan-200 border border-cyan-400/40 shadow-[0_0_16px_rgba(34,211,238,0.2)]'
                        : 'text-slate-300 hover:text-white hover:bg-white/5 border border-transparent'
                    }`
                  }
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{item.label}</span>
                </NavLink>
              );
            })}
          </nav>

          {/* Right HUD Controls */}
          <div className="flex items-center gap-2">
            {dbStatus && (
              <div
                title={dbStatus.label}
                className="hidden xl:flex items-center gap-1.5 glass-panel px-3 py-1.5 rounded-full text-[11px] font-mono text-slate-300"
              >
                <Database className={`w-3.5 h-3.5 ${dbStatus.isLiveNeon ? 'text-emerald-400' : 'text-amber-400'}`} />
                <span>{dbStatus.isLiveNeon ? 'Neon Live' : 'Local Demo DB'}</span>
              </div>
            )}

            <DataModeBadge isDemo={isDemoUser} />

            {/* Notification Popover */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setNotifOpen((v) => !v)}
                className="glass-panel relative p-2 rounded-full text-slate-200 hover:text-cyan-300 transition"
                aria-label="Notifications"
              >
                <Bell className="w-4 h-4" />
                {unreadCount > 0 && (
                  <span className="absolute -top-0.5 -right-0.5 w-4 h-4 rounded-full bg-rose-500 text-[10px] font-bold text-white flex items-center justify-center">
                    {unreadCount}
                  </span>
                )}
              </button>

              {notifOpen && (
                <div className="absolute right-0 mt-2 w-80 sm:w-96 glass-panel rounded-2xl p-3 z-50 border border-cyan-400/30">
                  <div className="flex items-center justify-between pb-2 mb-2 border-b border-slate-800">
                    <span className="text-xs font-semibold uppercase tracking-wider text-cyan-300">Command Alerts</span>
                    <button
                      type="button"
                      onClick={() => setNotifOpen(false)}
                      className="text-xs text-slate-400 hover:text-white"
                    >
                      Close
                    </button>
                  </div>
                  <div className="max-h-72 overflow-y-auto space-y-2">
                    {notifications.length === 0 ? (
                      <p className="text-xs text-slate-400 py-4 text-center">No notifications recorded.</p>
                    ) : (
                      notifications.slice(0, 8).map((n) => (
                        <div
                          key={n.id}
                          className={`p-2.5 rounded-xl border text-xs ${
                            n.read_status
                              ? 'border-slate-800/80 bg-slate-950/40 text-slate-400'
                              : 'border-cyan-500/30 bg-cyan-500/5 text-slate-100'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <span className="font-semibold">{n.title}</span>
                            {!n.read_status && (
                              <button
                                type="button"
                                onClick={() => handleMarkRead(n.id)}
                                className="text-cyan-400 hover:text-cyan-200 shrink-0"
                                title="Mark read"
                              >
                                <Check className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                          <p className="text-[11px] text-slate-300 mt-1">{n.description}</p>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={async () => {
                await logout();
                navigate('/');
              }}
              className="glass-panel px-3 py-1.5 rounded-full flex items-center gap-1.5 text-xs text-slate-300 hover:text-rose-300 transition"
              title="Sign Out"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{user?.name?.split(' ')[0] || 'Exit'}</span>
            </button>
          </div>
        </div>
      </header>

      {/* Mobile Bottom Floating Dock */}
      <nav className="lg:hidden fixed bottom-3 left-3 right-3 z-40 glass-panel rounded-2xl px-2 py-1.5 flex items-center justify-around border border-cyan-400/25">
        {navItems.map((item) => {
          const Icon = item.icon;
          return (
            <NavLink
              key={item.to}
              to={item.to}
              className={({ isActive }) =>
                `flex flex-col items-center gap-0.5 px-2.5 py-1 rounded-xl text-[10px] ${
                  isActive ? 'text-cyan-300 bg-cyan-500/15' : 'text-slate-400'
                }`
              }
            >
              <Icon className="w-4 h-4" />
              <span>{item.label.split(' ')[0]}</span>
            </NavLink>
          );
        })}
      </nav>
    </>
  );
}

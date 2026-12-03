import React, { useEffect, useState } from 'react';
import { FloatingCommandDock } from './FloatingCommandDock.jsx';
import { api } from '../../services/api.js';

export function AppShell({ children }) {
  const [dbStatus, setDbStatus] = useState(null);

  useEffect(() => {
    api
      .health()
      .then((d) => setDbStatus(d.database))
      .catch(() => {});
  }, []);

  return (
    <div className="min-h-screen hud-grid-bg text-slate-100 pb-20 lg:pb-10">
      <FloatingCommandDock dbStatus={dbStatus} />
      <main className="max-w-[1440px] mx-auto px-4 pt-3">{children}</main>
    </div>
  );
}

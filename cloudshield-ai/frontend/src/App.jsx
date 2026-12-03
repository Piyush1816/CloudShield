import React from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider, useAuth } from './contexts/AuthContext.jsx';
import { LandingPage } from './pages/LandingPage.jsx';
import { AuthPage } from './pages/AuthPage.jsx';
import { CommandCentrePage } from './pages/CommandCentrePage.jsx';
import { ProjectsPage } from './pages/ProjectsPage.jsx';
import { ProjectEnvironmentPage } from './pages/ProjectEnvironmentPage.jsx';
import { AwsIntegrationPage } from './pages/AwsIntegrationPage.jsx';
import { BlastRadiusPage } from './pages/BlastRadiusPage.jsx';
import { ReportsAuditPage } from './pages/ReportsAuditPage.jsx';

function ProtectedRoute({ children }) {
  const { user, loading } = useAuth();
  if (loading) {
    return (
      <div className="min-h-screen hud-grid-bg flex items-center justify-center text-sm font-mono text-cyan-300">
        Verifying CloudShield Session...
      </div>
    );
  }
  if (!user) return <Navigate to="/auth" replace />;
  return children;
}

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/" element={<LandingPage />} />
          <Route path="/auth" element={<AuthPage />} />
          <Route
            path="/command"
            element={
              <ProtectedRoute>
                <CommandCentrePage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/projects"
            element={
              <ProtectedRoute>
                <ProjectsPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/projects/:id"
            element={
              <ProtectedRoute>
                <ProjectEnvironmentPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/aws"
            element={
              <ProtectedRoute>
                <AwsIntegrationPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/blast-radius"
            element={
              <ProtectedRoute>
                <BlastRadiusPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/reports"
            element={
              <ProtectedRoute>
                <ReportsAuditPage />
              </ProtectedRoute>
            }
          />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  );
}

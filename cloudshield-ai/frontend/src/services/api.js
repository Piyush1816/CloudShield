const API_BASE = import.meta.env.VITE_API_BASE_URL || '/api';

// In-memory JWT fallback ONLY (never stored in localStorage or sessionStorage)
let inMemoryToken = null;

export function setInMemoryToken(token) {
  inMemoryToken = token || null;
}

export function getInMemoryToken() {
  return inMemoryToken;
}

async function request(path, options = {}) {
  const headers = {
    ...(options.body instanceof FormData ? {} : { 'Content-Type': 'application/json' }),
    ...(options.headers || {}),
  };

  if (inMemoryToken && !headers.Authorization) {
    headers.Authorization = `Bearer ${inMemoryToken}`;
  }

  const res = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers,
    credentials: 'include',
  });

  const contentType = res.headers.get('content-type') || '';
  if (contentType.includes('text/csv')) {
    if (!res.ok) throw new Error('Failed to export CSV report.');
    return res.text();
  }

  const payload = await res.json().catch(() => ({}));
  if (!res.ok || payload.success === false) {
    const message = payload?.error?.message || `Request failed (${res.status})`;
    const err = new Error(message);
    err.status = res.status;
    err.code = payload?.error?.code;
    err.details = payload?.error?.details;
    throw err;
  }

  return payload.data;
}

export const api = {
  health: () => request('/health'),

  // Auth
  register: (body) => request('/auth/register', { method: 'POST', body: JSON.stringify(body) }),
  login: (body) => request('/auth/login', { method: 'POST', body: JSON.stringify(body) }),
  demoSession: () => request('/auth/demo-session', { method: 'POST' }),
  logout: () => request('/auth/logout', { method: 'POST' }),
  me: () => request('/auth/me'),
  updateProfile: (body) => request('/auth/profile', { method: 'PUT', body: JSON.stringify(body) }),

  // Projects & Budgets
  listProjects: () => request('/projects'),
  createProject: (body) => request('/projects', { method: 'POST', body: JSON.stringify(body) }),
  getProject: (id) => request(`/projects/${id}`),
  updateProject: (id, body) => request(`/projects/${id}`, { method: 'PUT', body: JSON.stringify(body) }),
  deleteProject: (id) => request(`/projects/${id}`, { method: 'DELETE' }),
  getBudget: (id) => request(`/projects/${id}/budget`),
  updateBudget: (id, body) => request(`/projects/${id}/budget`, { method: 'PUT', body: JSON.stringify(body) }),
  getCosts: (id, qs = '') => request(`/projects/${id}/costs${qs}`),
  getForecast: (id) => request(`/projects/${id}/forecast`),
  getBudgetHistory: (id) => request(`/projects/${id}/budget-history`),

  // AI & Optimisation
  chatProjectAi: (id, body) => request(`/projects/${id}/ai/chat`, { method: 'POST', body: JSON.stringify(body) }),
  listProjectConversations: (id) => request(`/projects/${id}/ai/conversations`),
  runProjectOptimisation: (id) => request(`/projects/${id}/ai/optimise`, { method: 'POST' }),
  updateFindingStatus: (id, findingId, status) =>
    request(`/projects/${id}/findings/${findingId}`, { method: 'PUT', body: JSON.stringify({ status }) }),

  // Protection & Restoration
  getProtection: (id) => request(`/projects/${id}/protection`),
  updateProtection: (id, body) => request(`/projects/${id}/protection`, { method: 'PUT', body: JSON.stringify(body) }),
  evaluateProtection: (id) => request(`/projects/${id}/protection/evaluate`, { method: 'POST' }),
  approveProtection: (id, body) => request(`/projects/${id}/protection/approve`, { method: 'POST', body: JSON.stringify(body) }),
  estimateRestore: (id) => request(`/projects/${id}/restore/estimate`, { method: 'POST' }),
  requestRestore: (id) => request(`/projects/${id}/restore/request`, { method: 'POST' }),
  approveRestore: (id, body) => request(`/projects/${id}/restore/approve`, { method: 'POST', body: JSON.stringify(body) }),

  // AWS & Demo Simulation
  getAwsOnboarding: () => request('/aws/onboarding'),
  connectAws: (body) => request('/aws/connect', { method: 'POST', body: JSON.stringify(body) }),
  listAwsConnections: () => request('/aws/connections'),
  syncAws: (connectionId) => request('/aws/sync', { method: 'POST', body: JSON.stringify({ connectionId }) }),
  listAwsResources: () => request('/aws/resources'),
  listAwsCosts: () => request('/aws/costs'),
  simulateDemoSpend: (body) => request('/aws/demo/simulate-spend', { method: 'POST', body: JSON.stringify(body) }),

  // Analytics, Notifications, Audit & Reports
  getOverview: () => request('/analytics/overview'),
  getProjectComparison: () => request('/analytics/project-comparison'),
  getBlastRadius: () => request('/analytics/blast-radius'),
  getNotifications: () => request('/notifications'),
  markNotificationRead: (id) => request(`/notifications/${id}/read`, { method: 'PUT' }),
  getAuditLogs: () => request('/audit-logs'),
  exportCsv: () => request('/reports/csv'),
};

import { Router } from 'express';
import { requireAuth } from '../middleware/auth.js';
import {
  getOverview,
  getProjectComparison,
  getBlastRadius,
  getNotifications,
  markNotificationRead,
  getAuditLogs,
  exportCsvReport,
} from '../controllers/analyticsController.js';

const router = Router();
router.use(requireAuth);

router.get('/analytics/overview', getOverview);
router.get('/analytics/project-comparison', getProjectComparison);
router.get('/analytics/blast-radius', getBlastRadius);
router.get('/notifications', getNotifications);
router.put('/notifications/:id/read', markNotificationRead);
router.get('/audit-logs', getAuditLogs);
router.get('/reports/csv', exportCsvReport);

export default router;

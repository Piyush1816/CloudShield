import { Router } from 'express';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { validateBody, awsConnectSchema, simulateSpendSchema } from '../validators/schemas.js';
import {
  getOnboardingWizard,
  connectAws,
  listConnections,
  syncAws,
  listResources,
  listCosts,
  simulateDemoSpend,
} from '../controllers/awsController.js';

const router = Router();
router.use(requireAuth);

router.get('/onboarding', getOnboardingWizard);
router.post('/connect', requireRole('owner', 'admin'), validateBody(awsConnectSchema), connectAws);
router.get('/connections', listConnections);
router.post('/sync', requireRole('owner', 'admin', 'member'), syncAws);
router.get('/resources', listResources);
router.get('/costs', listCosts);
router.post('/demo/simulate-spend', validateBody(simulateSpendSchema), simulateDemoSpend);

export default router;

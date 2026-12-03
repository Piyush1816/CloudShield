import { Router } from 'express';
import { requireAuth, requireRole } from '../middleware/auth.js';
import {
  validateBody,
  projectCreateSchema,
  projectUpdateSchema,
  budgetUpdateSchema,
  aiChatSchema,
  protectionPolicyUpdateSchema,
  protectionApproveSchema,
  restoreApproveSchema,
} from '../validators/schemas.js';
import {
  listProjects,
  createProject,
  getProject,
  updateProject,
  deleteProject,
  getBudget,
  updateBudget,
  getCosts,
  getForecast,
  getBudgetHistory,
  scanProjectFindings,
} from '../controllers/projectController.js';
import { chatWithProject, listConversations, runOptimisation, updateFindingStatus } from '../controllers/aiController.js';
import {
  getProtection,
  updateProtectionPolicy,
  evaluateProtection,
  approveProtection,
  estimateRestore,
  requestRestore,
  approveRestore,
} from '../controllers/protectionController.js';

const router = Router();
router.use(requireAuth);

// Project CRUD
router.get('/', listProjects);
router.post('/', requireRole('owner', 'admin', 'member'), validateBody(projectCreateSchema), createProject);
router.get('/:id', getProject);
router.put('/:id', requireRole('owner', 'admin', 'member'), validateBody(projectUpdateSchema), updateProject);
router.delete('/:id', requireRole('owner', 'admin'), deleteProject);

// Budgets & Financial Intelligence
router.get('/:id/budget', getBudget);
router.put('/:id/budget', requireRole('owner', 'admin', 'member'), validateBody(budgetUpdateSchema), updateBudget);
router.get('/:id/costs', getCosts);
router.get('/:id/forecast', getForecast);
router.get('/:id/budget-history', getBudgetHistory);
router.post('/:id/findings/scan', scanProjectFindings);

// Gemini Project AI Assistant & Optimisation
router.post('/:id/ai/chat', validateBody(aiChatSchema), chatWithProject);
router.get('/:id/ai/conversations', listConversations);
router.post('/:id/ai/optimise', runOptimisation);
router.put('/:id/findings/:findingId', requireRole('owner', 'admin', 'member'), updateFindingStatus);

// Intelligent Budget Guard Protection
router.get('/:id/protection', getProtection);
router.put('/:id/protection', requireRole('owner', 'admin'), validateBody(protectionPolicyUpdateSchema), updateProtectionPolicy);
router.post('/:id/protection/evaluate', evaluateProtection);
router.post('/:id/protection/approve', requireRole('owner', 'admin'), validateBody(protectionApproveSchema), approveProtection);

// Service Restoration & Budget Revision
router.post('/:id/restore/estimate', estimateRestore);
router.post('/:id/restore/request', requestRestore);
router.post('/:id/restore/approve', requireRole('owner', 'admin'), validateBody(restoreApproveSchema), approveRestore);

export default router;

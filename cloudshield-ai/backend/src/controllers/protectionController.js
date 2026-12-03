import crypto from 'crypto';
import { query } from '../config/db.js';
import { AppError, asyncHandler } from '../utils/errors.js';
import {
  getProtectionState,
  evaluateBudgetGuard,
  approveProtectionActions,
} from '../services/protection/budgetGuardService.js';
import {
  estimateProjectRestoration,
  approveAndExecuteRestoration,
} from '../services/restoration/restorationService.js';

export const getProtection = asyncHandler(async (req, res) => {
  const state = await getProtectionState(req.params.id, req.user.id);
  res.json({ success: true, data: state });
});

export const updateProtectionPolicy = asyncHandler(async (req, res) => {
  const { id: projectId } = req.params;
  const { protectionMode, thresholdPercentage, allowedResourceTypes, allowlistedResources, protectedResources, autoActionEnabled } =
    req.body;

  const projRes = await query('SELECT * FROM projects WHERE id = $1 AND user_id = $2', [projectId, req.user.id]);
  if (projRes.rows.length === 0) throw new AppError('Project not found.', 404, 'PROJECT_NOT_FOUND');

  await query(
    `UPDATE projects SET protection_mode = $1, protection_threshold = $2, updated_at = NOW() WHERE id = $3`,
    [protectionMode, thresholdPercentage, projectId]
  );

  const policyUpd = await query(
    `UPDATE protection_policies
     SET protection_mode = $1,
         threshold_percentage = $2,
         allowed_resource_types = COALESCE($3::jsonb, allowed_resource_types),
         allowlisted_resources = COALESCE($4::jsonb, allowlisted_resources),
         protected_resources = COALESCE($5::jsonb, protected_resources),
         auto_action_enabled = COALESCE($6, auto_action_enabled),
         updated_at = NOW()
     WHERE project_id = $7
     RETURNING *`,
    [
      protectionMode,
      thresholdPercentage,
      allowedResourceTypes ? JSON.stringify(allowedResourceTypes) : null,
      allowlistedResources ? JSON.stringify(allowlistedResources) : null,
      protectedResources ? JSON.stringify(protectedResources) : null,
      autoActionEnabled ?? protectionMode === 'autonomous',
      projectId,
    ]
  );

  await query(
    `INSERT INTO audit_logs (id, user_id, project_id, action, details, is_demo)
     VALUES ($1, $2, $3, 'PROTECTION_POLICY_UPDATED', $4, $5)`,
    [crypto.randomUUID(), req.user.id, projectId, JSON.stringify(req.body), projRes.rows[0].is_demo]
  );

  res.json({ success: true, data: { policy: policyUpd.rows[0] } });
});

export const evaluateProtection = asyncHandler(async (req, res) => {
  const result = await evaluateBudgetGuard({
    projectId: req.params.id,
    userId: req.user.id,
    forceEvaluate: true,
  });
  res.json({ success: true, data: result });
});

export const approveProtection = asyncHandler(async (req, res) => {
  const result = await approveProtectionActions({
    projectId: req.params.id,
    userId: req.user.id,
    resourceIdentifiers: req.body.resourceIdentifiers,
    reason: req.body.reason,
  });
  res.json({ success: true, data: result });
});

export const estimateRestore = asyncHandler(async (req, res) => {
  const estimate = await estimateProjectRestoration({
    projectId: req.params.id,
    userId: req.user.id,
  });
  res.json({ success: true, data: { estimate } });
});

export const requestRestore = asyncHandler(async (req, res) => {
  const estimate = await estimateProjectRestoration({
    projectId: req.params.id,
    userId: req.user.id,
  });

  await query(
    `INSERT INTO audit_logs (id, user_id, project_id, action, details, is_demo)
     VALUES ($1, $2, $3, 'RESTORATION_REQUESTED', $4, $5)`,
    [
      crypto.randomUUID(),
      req.user.id,
      req.params.id,
      JSON.stringify({ stoppedCount: estimate.stoppedResources.length, projectedTotal: estimate.projectedTotalMonthlySpend }),
      estimate.isDemo,
    ]
  );

  res.json({
    success: true,
    data: {
      status: 'awaiting_approval',
      estimate,
    },
  });
});

export const approveRestore = asyncHandler(async (req, res) => {
  const result = await approveAndExecuteRestoration({
    projectId: req.params.id,
    userId: req.user.id,
    ...req.body,
  });
  res.json({ success: true, data: result });
});

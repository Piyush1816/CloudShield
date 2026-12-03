import crypto from 'crypto';
import { withTransaction, query } from '../../config/db.js';
import { AppError } from '../../utils/errors.js';
import { roundCurrency, evaluateBudgetStatus } from '../billing/budgetEngine.js';
import { executeLiveEc2Start } from '../aws/awsService.js';
import { detectForgottenResources } from '../optimisation/forgottenResourceDetector.js';

export const RESTORATION_DISCLAIMER =
  'CloudShield restores eligible stopped AWS resources within your connected account. CloudShield cannot independently reverse an AWS-initiated account suspension.';

/**
 * Computes dependency-ordered restoration cost estimates, projected expenditure,
 * and optimisation alternatives so users are not forced to raise budget unnecessarily.
 */
export async function estimateProjectRestoration({ projectId, userId }) {
  const projRes = await query('SELECT * FROM projects WHERE id = $1 AND user_id = $2', [projectId, userId]);
  if (projRes.rows.length === 0) throw new AppError('Project not found.', 404, 'PROJECT_NOT_FOUND');
  const project = projRes.rows[0];

  const resourcesRes = await query('SELECT * FROM project_resources WHERE project_id = $1', [projectId]);
  const resources = resourcesRes.rows;
  const stoppedResources = resources.filter((r) => r.lifecycle_status === 'stopped');

  const costRes = await query('SELECT * FROM cost_records WHERE project_id = $1', [projectId]);
  const actualSpend = roundCurrency(costRes.rows.reduce((s, r) => s + Number(r.actual_cost), 0));

  // Dependency-aware order: infrastructure/LB -> API/service -> batch/worker
  const orderedStopped = [...stoppedResources].sort((a, b) => {
    const rank = (r) => {
      const t = (r.resource_type || '').toUpperCase();
      if (t === 'ELB' || t === 'NAT_GATEWAY') return 1;
      if ((r.dependencies || []).length === 0) return 2;
      return 3;
    };
    return rank(a) - rank(b);
  });

  const estimatedRestartMonthlyCost = roundCurrency(
    orderedStopped.reduce((s, r) => s + Number(r.estimated_monthly_cost || 0), 0)
  );
  // Remaining fraction of month impact (~50% conservative estimate for mid-month restart)
  const projectedAddedSpendThisMonth = roundCurrency(estimatedRestartMonthlyCost * 0.5);
  const projectedTotalMonthlySpend = roundCurrency(actualSpend + projectedAddedSpendThisMonth);

  const openFindingsRes = await query(
    `SELECT * FROM optimization_findings WHERE project_id = $1 AND status IN ('open', 'approved')`,
    [projectId]
  );
  const detectedFindings =
    openFindingsRes.rows.length > 0
      ? openFindingsRes.rows.map((f) => ({
          findingType: f.finding_type,
          resourceIdentifier: f.resource_identifier,
          recommendation: f.recommendation,
          estimatedSavings: Number(f.estimated_savings),
        }))
      : detectForgottenResources({ project, resources });

  const potentialOptimisationSavings = roundCurrency(
    detectedFindings.reduce((s, f) => s + Number(f.estimatedSavings || 0), 0)
  );

  const optimisedProjectedSpend = roundCurrency(Math.max(actualSpend, projectedTotalMonthlySpend - potentialOptimisationSavings));
  const originalBudget = Number(project.monthly_budget);
  const recommendedBudget =
    optimisedProjectedSpend <= originalBudget
      ? originalBudget
      : roundCurrency(Math.ceil((projectedTotalMonthlySpend * 1.1) / 5) * 5);

  return {
    projectId,
    projectName: project.name,
    isDemo: project.is_demo,
    originalBudget,
    actualSpend,
    stoppedResources: orderedStopped.map((r, index) => ({
      order: index + 1,
      resourceIdentifier: r.resource_identifier,
      resourceName: r.resource_name,
      resourceType: r.resource_type,
      region: r.region,
      currentState: r.lifecycle_status,
      estimatedMonthlyCost: Number(r.estimated_monthly_cost),
      dependencies: r.dependencies || [],
    })),
    estimatedRestartMonthlyCost,
    projectedTotalMonthlySpend,
    potentialOptimisationSavings,
    optimisedProjectedSpend,
    canRestoreWithinOriginalBudgetWithOptimisation: optimisedProjectedSpend <= originalBudget,
    recommendedBudget,
    optimisationOptions: detectedFindings,
    disclaimer: RESTORATION_DISCLAIMER,
  };
}

/**
 * Approves and executes controlled dependency-aware restoration.
 * Supports optional budget revision or documented temporary budget exception.
 */
export async function approveAndExecuteRestoration({
  projectId,
  userId,
  newBudget = null,
  budgetRevisionReason = '',
  isTemporaryException = false,
  exceptionExpiresAt = null,
  resourceIdentifiers = [],
  applyOptimisationFirst = false,
}) {
  return withTransaction(async (client) => {
    const projRes = await client.query('SELECT * FROM projects WHERE id = $1 AND user_id = $2', [projectId, userId]);
    if (projRes.rows.length === 0) throw new AppError('Project not found.', 404, 'PROJECT_NOT_FOUND');
    const project = projRes.rows[0];

    const oldBudget = Number(project.monthly_budget);
    let effectiveBudget = oldBudget;

    if (newBudget !== null && newBudget !== undefined) {
      const parsedNew = Number(newBudget);
      if (Number.isNaN(parsedNew) || parsedNew <= 0) {
        throw new AppError('Revised monthly budget must be greater than zero.', 400, 'INVALID_BUDGET');
      }
      if (!budgetRevisionReason || budgetRevisionReason.trim().length < 3) {
        throw new AppError('A reason is required for budget revision or temporary exception.', 400, 'REASON_REQUIRED');
      }

      effectiveBudget = parsedNew;
      await client.query('UPDATE projects SET monthly_budget = $1, updated_at = NOW() WHERE id = $2', [effectiveBudget, projectId]);
      await client.query(
        `INSERT INTO budget_history (id, project_id, old_budget, new_budget, reason, is_temporary_exception, exception_expires_at, approved_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [
          crypto.randomUUID(),
          projectId,
          oldBudget,
          effectiveBudget,
          budgetRevisionReason,
          Boolean(isTemporaryException),
          exceptionExpiresAt || null,
          userId,
        ]
      );
    }

    const resourcesRes = await client.query(`SELECT * FROM project_resources WHERE project_id = $1 AND lifecycle_status = 'stopped'`, [
      projectId,
    ]);
    let stopped = resourcesRes.rows;
    if (resourceIdentifiers.length > 0) {
      stopped = stopped.filter((r) => resourceIdentifiers.includes(r.resource_identifier));
    }

    if (stopped.length === 0) {
      throw new AppError('No stopped resources found to restore.', 400, 'NO_STOPPED_RESOURCES');
    }

    const connRes = project.aws_connection_id
      ? await client.query('SELECT * FROM aws_connections WHERE id = $1', [project.aws_connection_id])
      : { rows: [] };
    const conn = connRes.rows[0] || null;

    const restoredResources = [];
    for (const res of stopped) {
      let execStatus = 'failed';
      let awsResponse = {};

      if (project.is_demo || !conn || conn.is_demo) {
        execStatus = 'simulated';
        awsResponse = { demoSimulation: true, verifiedState: 'running', message: 'DEMO SIMULATION: Resource restarted.' };
      } else if (conn.permissions_scope !== 'read_and_protect') {
        throw new AppError('AWS connection lacks read_and_protect permission to restart live EC2 instances.', 403, 'INSUFFICIENT_AWS_SCOPE');
      } else {
        awsResponse = await executeLiveEc2Start({
          roleArn: conn.role_arn,
          externalId: conn.external_id_reference,
          region: res.region || conn.region,
          instanceId: res.resource_identifier,
        });
        execStatus = awsResponse.awsConfirmed ? 'succeeded' : 'failed';
      }

      await client.query(
        `INSERT INTO resource_actions
         (id, project_id, resource_identifier, action_type, previous_state, requested_state, execution_status, approved_by, reason, idempotency_key, aws_response, is_demo, completed_at)
         VALUES ($1, $2, $3, 'restore_compute', $4, 'running', $5, $6, $7, $8, $9, $10, NOW())`,
        [
          crypto.randomUUID(),
          projectId,
          res.resource_identifier,
          res.lifecycle_status,
          execStatus,
          userId,
          budgetRevisionReason || (applyOptimisationFirst ? 'Restored with optimisation plan' : 'User approved restoration'),
          `restore-${projectId}-${res.resource_identifier}-${Date.now()}`,
          JSON.stringify(awsResponse),
          project.is_demo,
        ]
      );

      if (execStatus === 'succeeded' || execStatus === 'simulated') {
        await client.query(
          `UPDATE project_resources SET lifecycle_status = 'running', last_seen_at = NOW()
           WHERE project_id = $1 AND resource_identifier = $2`,
          [projectId, res.resource_identifier]
        );
      }

      restoredResources.push({
        resourceIdentifier: res.resource_identifier,
        executionStatus: execStatus,
        verifiedState: execStatus === 'succeeded' || execStatus === 'simulated' ? 'running' : res.lifecycle_status,
        awsResponse,
      });
    }

    // Recalculate project status against effective budget
    const costRes = await client.query('SELECT * FROM cost_records WHERE project_id = $1', [projectId]);
    const actualSpend = roundCurrency(costRes.rows.reduce((s, r) => s + Number(r.actual_cost), 0));
    const evalAfter = evaluateBudgetStatus({
      monthlyBudget: effectiveBudget,
      actualSpend,
      currency: project.currency,
      protectionThreshold: Number(project.protection_threshold),
      isProtectedMode: false,
    });

    const allRestored = restoredResources.every((r) => r.executionStatus === 'succeeded' || r.executionStatus === 'simulated');
    const finalStatus = allRestored ? evalAfter.projectStatus : 'protected';

    await client.query(
      `UPDATE projects SET status = $1, protected_at = CASE WHEN $1 = 'protected' THEN protected_at ELSE NULL END, protected_reason = CASE WHEN $1 = 'protected' THEN protected_reason ELSE NULL END, updated_at = NOW() WHERE id = $2`,
      [finalStatus, projectId]
    );

    await client.query(
      `INSERT INTO notifications (id, user_id, project_id, title, description, severity, category)
       VALUES ($1, $2, $3, $4, $5, 'success', 'restoration')`,
      [
        crypto.randomUUID(),
        userId,
        projectId,
        `${project.name} services restored`,
        `Restored ${restoredResources.length} resource(s). Budget: $${effectiveBudget}. Status: ${finalStatus}.`,
      ]
    );

    await client.query(
      `INSERT INTO audit_logs (id, user_id, project_id, action, details, is_demo)
       VALUES ($1, $2, $3, 'SERVICE_RESTORATION_COMPLETED', $4, $5)`,
      [
        crypto.randomUUID(),
        userId,
        projectId,
        JSON.stringify({ oldBudget, effectiveBudget, isTemporaryException, restoredResources }),
        project.is_demo,
      ]
    );

    return {
      restoredResources,
      oldBudget,
      effectiveBudget,
      projectStatus: finalStatus,
      disclaimer: RESTORATION_DISCLAIMER,
    };
  });
}

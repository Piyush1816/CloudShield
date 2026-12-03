import crypto from 'crypto';
import { withTransaction, query } from '../../config/db.js';
import { AppError } from '../../utils/errors.js';
import { evaluateBudgetStatus, roundCurrency } from '../billing/budgetEngine.js';
import { executeLiveEc2Stop } from '../aws/awsService.js';
import { buildProjectAiContext, generateProtectionInvestigationSummary } from '../gemini/geminiService.js';
import { calculateProjectForecast } from '../forecasting/forecastService.js';

const PROTECTED_RESOURCE_TYPES = new Set(['RDS', 'DYNAMODB', 'EBS', 'S3', 'EFS', 'AURORA', 'VPC']);
const REVERSIBLE_COMPUTE_TYPES = new Set(['EC2', 'ECS']);

export const AWS_BILLING_DISCLAIMER =
  'Important: Crossing a CloudShield budget threshold does not guarantee AWS will suspend or restrict your AWS account. CloudShield executes only reversible, policy-authorized actions on eligible non-critical resources.';

export function classifyResourceProtectionEligibility(resource, policy) {
  const type = (resource.resource_type || '').toUpperCase();
  const criticality = (resource.criticality || '').toLowerCase();
  const protectedList = new Set(policy?.protected_resources || []);
  const allowlisted = new Set(policy?.allowlisted_resources || []);
  const allowedTypes = new Set((policy?.allowed_resource_types || ['EC2', 'ECS']).map((t) => t.toUpperCase()));

  if (protectedList.has(resource.resource_identifier)) {
    return { eligible: false, reason: 'Explicitly pinned in project protected resources list.' };
  }
  if (criticality === 'production-critical' || criticality === 'shared') {
    return { eligible: false, reason: `Marked ${criticality}; protected against automated shutdown.` };
  }
  if (PROTECTED_RESOURCE_TYPES.has(type)) {
    return { eligible: false, reason: `${type} persistent/database/core networking resource is never auto-stopped.` };
  }
  if (!REVERSIBLE_COMPUTE_TYPES.has(type) || !allowedTypes.has(type)) {
    return { eligible: false, reason: `Resource type ${type} is not enabled for reversible compute shutdown.` };
  }
  if (resource.lifecycle_status !== 'running') {
    return { eligible: false, reason: `Current state is ${resource.lifecycle_status} (must be running).` };
  }
  if (policy?.protection_mode === 'autonomous' && allowlisted.size > 0 && !allowlisted.has(resource.resource_identifier)) {
    return { eligible: false, reason: 'Autonomous mode requires resource to be in explicit allowlist.' };
  }

  return { eligible: true, reason: 'Eligible non-critical reversible compute resource.' };
}

/**
 * Evaluates a project's Intelligent Budget Guard policy in a locked transaction.
 */
export async function evaluateBudgetGuard({ projectId, userId, forceEvaluate = false }) {
  return withTransaction(async (client) => {
    const projRes = await client.query('SELECT * FROM projects WHERE id = $1 AND user_id = $2', [projectId, userId]);
    if (projRes.rows.length === 0) {
      throw new AppError('Project not found.', 404, 'PROJECT_NOT_FOUND');
    }
    const project = projRes.rows[0];

    // Ensure protection policy exists
    let policyRes = await client.query('SELECT * FROM protection_policies WHERE project_id = $1', [projectId]);
    if (policyRes.rows.length === 0) {
      const policyId = crypto.randomUUID();
      await client.query(
        `INSERT INTO protection_policies (id, project_id, protection_mode, threshold_percentage)
         VALUES ($1, $2, $3, $4)`,
        [policyId, projectId, project.protection_mode || 'assisted', project.protection_threshold || 130]
      );
      policyRes = await client.query('SELECT * FROM protection_policies WHERE project_id = $1', [projectId]);
    }
    const policy = policyRes.rows[0];

    if (policy.execution_lock) {
      throw new AppError('Protection evaluation already in progress for this project.', 409, 'PROTECTION_LOCKED');
    }

    // Acquire execution lock
    await client.query('UPDATE protection_policies SET execution_lock = TRUE, updated_at = NOW() WHERE id = $1', [policy.id]);

    try {
      const costRes = await client.query('SELECT * FROM cost_records WHERE project_id = $1', [projectId]);
      const actualSpend = roundCurrency(costRes.rows.reduce((s, r) => s + Number(r.actual_cost), 0));

      const evalResult = evaluateBudgetStatus({
        monthlyBudget: Number(project.monthly_budget),
        actualSpend,
        currency: project.currency,
        protectionThreshold: Number(policy.threshold_percentage || project.protection_threshold || 130),
        warningThresholds: project.warning_thresholds,
        isProtectedMode: project.status === 'protected',
      });

      const resourcesRes = await client.query('SELECT * FROM project_resources WHERE project_id = $1', [projectId]);
      const resources = resourcesRes.rows;

      const eligibleResources = [];
      const protectedResources = [];

      for (const r of resources) {
        const cls = classifyResourceProtectionEligibility(r, policy);
        if (cls.eligible) {
          eligibleResources.push({ ...r, eligibilityReason: cls.reason });
        } else {
          protectedResources.push({ ...r, protectionReason: cls.reason });
        }
      }

      // Record threshold alerts if newly crossed
      for (const alert of evalResult.triggeredAlerts) {
        const existingAlert = await client.query(
          `SELECT id FROM budget_alerts WHERE project_id = $1 AND threshold = $2 AND status = 'active'`,
          [projectId, alert.threshold]
        );
        if (existingAlert.rows.length === 0) {
          await client.query(
            `INSERT INTO budget_alerts (id, project_id, threshold, actual_cost, budget_amount, alert_type, status, message)
             VALUES ($1, $2, $3, $4, $5, $6, 'active', $7)`,
            [
              crypto.randomUUID(),
              projectId,
              alert.threshold,
              actualSpend,
              project.monthly_budget,
              alert.alertType,
              alert.message,
            ]
          );
        }
      }

      if (!evalResult.protectionTriggered && !forceEvaluate) {
        await client.query('UPDATE protection_policies SET execution_lock = FALSE WHERE id = $1', [policy.id]);
        return {
          triggered: false,
          disclaimer: AWS_BILLING_DISCLAIMER,
          evaluation: evalResult,
          policy,
          eligibleResources,
          protectedResources,
          executedActions: [],
          pendingActions: [],
        };
      }

      if (!evalResult.protectionTriggered && forceEvaluate) {
        await client.query('UPDATE protection_policies SET execution_lock = FALSE WHERE id = $1', [policy.id]);
        return {
          triggered: false,
          message: `Actual spend (${evalResult.percentageConsumed}%) has not exceeded protection threshold (${evalResult.protectionThreshold}%).`,
          disclaimer: AWS_BILLING_DISCLAIMER,
          evaluation: evalResult,
          policy,
          eligibleResources,
          protectedResources,
          executedActions: [],
          pendingActions: [],
        };
      }

      // Protection threshold (>130%) has been exceeded!
      const forecast = calculateProjectForecast({
        monthlyBudget: project.monthly_budget,
        actualSpend,
      });
      const aiCtx = buildProjectAiContext({
        project,
        budgetEvaluation: evalResult,
        forecast,
        resources,
      });
      const investigation = await generateProtectionInvestigationSummary({
        projectContext: aiCtx,
        reason: `Actual spend $${actualSpend} (${evalResult.percentageConsumed}%) exceeded ${evalResult.protectionThreshold}% threshold.`,
        eligibleResources,
        protectedResources,
      });

      const executedActions = [];
      const pendingActions = [];

      if (policy.protection_mode === 'monitor') {
        await client.query(
          `INSERT INTO notifications (id, user_id, project_id, title, description, severity, category)
           VALUES ($1, $2, $3, $4, $5, 'critical', 'protection')`,
          [
            crypto.randomUUID(),
            userId,
            projectId,
            `[MONITOR] ${project.name} exceeded ${evalResult.protectionThreshold}% threshold`,
            `${investigation.summary} (Monitor Mode: no automated shutdown executed.)`,
          ]
        );
      } else if (policy.protection_mode === 'assisted' || eligibleResources.length === 0) {
        // Create pending_approval records idempotently for eligible resources (or human intervention notice if none)
        for (const res of eligibleResources) {
          const idempKey = `assist-stop-${projectId}-${res.resource_identifier}-${new Date().toISOString().slice(0, 13)}`;
          const existing = await client.query('SELECT * FROM resource_actions WHERE idempotency_key = $1', [idempKey]);
          if (existing.rows.length === 0) {
            const actionId = crypto.randomUUID();
            await client.query(
              `INSERT INTO resource_actions
               (id, project_id, resource_identifier, action_type, previous_state, requested_state, execution_status, reason, idempotency_key, is_demo)
               VALUES ($1, $2, $3, 'stop_compute', $4, 'stopped', 'pending_approval', $5, $6, $7)`,
              [
                actionId,
                projectId,
                res.resource_identifier,
                res.lifecycle_status,
                `Budget Guard (> ${evalResult.protectionThreshold}%): awaiting user approval to stop non-critical compute.`,
                idempKey,
                project.is_demo,
              ]
            );
            pendingActions.push({ id: actionId, resource_identifier: res.resource_identifier, status: 'pending_approval' });
          } else {
            pendingActions.push(existing.rows[0]);
          }
        }

        await client.query(
          `INSERT INTO notifications (id, user_id, project_id, title, description, severity, category)
           VALUES ($1, $2, $3, $4, $5, 'critical', 'protection')`,
          [
            crypto.randomUUID(),
            userId,
            projectId,
            `Approval Required: ${project.name} exceeded ${evalResult.protectionThreshold}% budget`,
            eligibleResources.length > 0
              ? `${eligibleResources.length} eligible non-critical resource(s) queued for your approval.`
              : 'No safe automated action available — immediate human review required.',
          ]
        );
      } else if (policy.protection_mode === 'autonomous') {
        const connRes = project.aws_connection_id
          ? await client.query('SELECT * FROM aws_connections WHERE id = $1', [project.aws_connection_id])
          : { rows: [] };
        const conn = connRes.rows[0] || null;

        for (const res of eligibleResources) {
          const idempKey = `auto-stop-${projectId}-${res.resource_identifier}-${new Date().toISOString().slice(0, 13)}`;
          const existing = await client.query('SELECT * FROM resource_actions WHERE idempotency_key = $1', [idempKey]);
          if (existing.rows.length > 0) continue;

          const actionId = crypto.randomUUID();
          let execStatus = 'failed';
          let awsResponse = {};

          if (project.is_demo || !conn || conn.is_demo) {
            execStatus = 'simulated';
            awsResponse = { demoSimulation: true, message: 'DEMO SIMULATION: Reversible compute stop simulated.' };
          } else if (conn.permissions_scope !== 'read_and_protect') {
            execStatus = 'failed';
            awsResponse = { error: 'Connection permissions_scope is read_only; automated stop denied.' };
          } else {
            try {
              awsResponse = await executeLiveEc2Stop({
                roleArn: conn.role_arn,
                externalId: conn.external_id_reference,
                region: res.region || conn.region,
                instanceId: res.resource_identifier,
              });
              execStatus = awsResponse.awsConfirmed ? 'succeeded' : 'failed';
            } catch (awsErr) {
              execStatus = 'failed';
              awsResponse = { error: awsErr.message };
            }
          }

          await client.query(
            `INSERT INTO resource_actions
             (id, project_id, resource_identifier, action_type, previous_state, requested_state, execution_status, approved_by, reason, idempotency_key, aws_response, is_demo, completed_at)
             VALUES ($1, $2, $3, 'stop_compute', $4, 'stopped', $5, $6, $7, $8, $9, $10, NOW())`,
            [
              actionId,
              projectId,
              res.resource_identifier,
              res.lifecycle_status,
              execStatus,
              userId,
              `Autonomous Budget Guard triggered at ${evalResult.percentageConsumed}%`,
              idempKey,
              JSON.stringify(awsResponse),
              project.is_demo,
            ]
          );

          if (execStatus === 'succeeded' || execStatus === 'simulated') {
            await client.query(
              `UPDATE project_resources SET lifecycle_status = 'stopped', last_seen_at = NOW()
               WHERE project_id = $1 AND resource_identifier = $2`,
              [projectId, res.resource_identifier]
            );
            executedActions.push({ id: actionId, resource_identifier: res.resource_identifier, execution_status: execStatus });
          }
        }

        if (executedActions.length > 0) {
          await client.query(
            `UPDATE projects SET status = 'protected', protected_at = NOW(), protected_reason = $2, updated_at = NOW() WHERE id = $1`,
            [projectId, `Autonomous Budget Guard stopped ${executedActions.length} eligible resource(s) at ${evalResult.percentageConsumed}% spend.`]
          );
        }
      }

      await client.query(
        `INSERT INTO audit_logs (id, user_id, project_id, action, details, is_demo)
         VALUES ($1, $2, $3, 'BUDGET_GUARD_EVALUATED', $4, $5)`,
        [
          crypto.randomUUID(),
          userId,
          projectId,
          JSON.stringify({
            mode: policy.protection_mode,
            percentageConsumed: evalResult.percentageConsumed,
            executedCount: executedActions.length,
            pendingCount: pendingActions.length,
          }),
          project.is_demo,
        ]
      );

      await client.query('UPDATE protection_policies SET execution_lock = FALSE WHERE id = $1', [policy.id]);

      return {
        triggered: true,
        disclaimer: AWS_BILLING_DISCLAIMER,
        investigation,
        evaluation: evalResult,
        policy,
        eligibleResources,
        protectedResources,
        executedActions,
        pendingActions,
      };
    } catch (err) {
      await client.query('UPDATE protection_policies SET execution_lock = FALSE WHERE id = $1', [policy.id]);
      throw err;
    }
  });
}

/**
 * Approves and executes pending or selected protection shutdown actions.
 */
export async function approveProtectionActions({ projectId, userId, resourceIdentifiers = [], reason = 'User approved Budget Guard protection.' }) {
  return withTransaction(async (client) => {
    const projRes = await client.query('SELECT * FROM projects WHERE id = $1 AND user_id = $2', [projectId, userId]);
    if (projRes.rows.length === 0) throw new AppError('Project not found.', 404, 'PROJECT_NOT_FOUND');
    const project = projRes.rows[0];

    const policyRes = await client.query('SELECT * FROM protection_policies WHERE project_id = $1', [projectId]);
    const policy = policyRes.rows[0];

    const resourcesRes = await client.query('SELECT * FROM project_resources WHERE project_id = $1', [projectId]);
    const resources = resourcesRes.rows;

    const targetList =
      resourceIdentifiers.length > 0
        ? resources.filter((r) => resourceIdentifiers.includes(r.resource_identifier))
        : resources.filter((r) => classifyResourceProtectionEligibility(r, policy).eligible);

    if (targetList.length === 0) {
      throw new AppError('No eligible non-critical running resources found to stop.', 400, 'NO_ELIGIBLE_RESOURCES');
    }

    const connRes = project.aws_connection_id
      ? await client.query('SELECT * FROM aws_connections WHERE id = $1', [project.aws_connection_id])
      : { rows: [] };
    const conn = connRes.rows[0] || null;

    const results = [];
    for (const res of targetList) {
      const eligibility = classifyResourceProtectionEligibility(res, policy);
      if (!eligibility.eligible) {
        throw new AppError(`Cannot stop protected resource ${res.resource_identifier}: ${eligibility.reason}`, 403, 'RESOURCE_PROTECTED');
      }

      let execStatus = 'failed';
      let awsResponse = {};

      if (project.is_demo || !conn || conn.is_demo) {
        execStatus = 'simulated';
        awsResponse = { demoSimulation: true, message: 'DEMO SIMULATION: Resource stopped under approved protection.' };
      } else if (conn.permissions_scope !== 'read_and_protect') {
        throw new AppError('AWS connection is read-only. Grant read_and_protect scope before stopping live EC2 instances.', 403, 'INSUFFICIENT_AWS_SCOPE');
      } else {
        awsResponse = await executeLiveEc2Stop({
          roleArn: conn.role_arn,
          externalId: conn.external_id_reference,
          region: res.region || conn.region,
          instanceId: res.resource_identifier,
        });
        execStatus = awsResponse.awsConfirmed ? 'succeeded' : 'failed';
      }

      // Resolve any existing pending_approval rows for this resource
      await client.query(
        `UPDATE resource_actions SET execution_status = $1, approved_by = $2, aws_response = $3, completed_at = NOW()
         WHERE project_id = $4 AND resource_identifier = $5 AND execution_status = 'pending_approval'`,
        [execStatus, userId, JSON.stringify(awsResponse), projectId, res.resource_identifier]
      );

      const actionId = crypto.randomUUID();
      await client.query(
        `INSERT INTO resource_actions
         (id, project_id, resource_identifier, action_type, previous_state, requested_state, execution_status, approved_by, reason, idempotency_key, aws_response, is_demo, completed_at)
         VALUES ($1, $2, $3, 'stop_compute', $4, 'stopped', $5, $6, $7, $8, $9, $10, NOW())`,
        [
          actionId,
          projectId,
          res.resource_identifier,
          res.lifecycle_status,
          execStatus,
          userId,
          reason,
          `approved-stop-${projectId}-${res.resource_identifier}-${Date.now()}`,
          JSON.stringify(awsResponse),
          project.is_demo,
        ]
      );

      if (execStatus === 'succeeded' || execStatus === 'simulated') {
        await client.query(
          `UPDATE project_resources SET lifecycle_status = 'stopped', last_seen_at = NOW()
           WHERE project_id = $1 AND resource_identifier = $2`,
          [projectId, res.resource_identifier]
        );
      }

      results.push({ resourceIdentifier: res.resource_identifier, executionStatus: execStatus, awsResponse });
    }

    await client.query(
      `UPDATE projects SET status = 'protected', protected_at = NOW(), protected_reason = $2, updated_at = NOW() WHERE id = $1`,
      [projectId, reason]
    );

    await client.query(
      `INSERT INTO notifications (id, user_id, project_id, title, description, severity, category)
       VALUES ($1, $2, $3, $4, $5, 'warning', 'protection')`,
      [
        crypto.randomUUID(),
        userId,
        projectId,
        `${project.name} entered Protected Mode`,
        `${results.length} eligible resource(s) stopped (${project.is_demo ? 'DEMO SIMULATION' : 'AWS confirmed'}).`,
      ]
    );

    await client.query(
      `INSERT INTO audit_logs (id, user_id, project_id, action, details, is_demo)
       VALUES ($1, $2, $3, 'PROTECTION_APPROVED_AND_EXECUTED', $4, $5)`,
      [crypto.randomUUID(), userId, projectId, JSON.stringify({ results, reason }), project.is_demo]
    );

    return { results, projectStatus: 'protected', disclaimer: AWS_BILLING_DISCLAIMER };
  });
}

export async function getProtectionState(projectId, userId) {
  const projRes = await query('SELECT * FROM projects WHERE id = $1 AND user_id = $2', [projectId, userId]);
  if (projRes.rows.length === 0) throw new AppError('Project not found.', 404, 'PROJECT_NOT_FOUND');
  const project = projRes.rows[0];

  const policyRes = await query('SELECT * FROM protection_policies WHERE project_id = $1', [projectId]);
  const resourcesRes = await query('SELECT * FROM project_resources WHERE project_id = $1', [projectId]);
  const actionsRes = await query('SELECT * FROM resource_actions WHERE project_id = $1 ORDER BY created_at DESC LIMIT 20', [projectId]);

  const policy = policyRes.rows[0] || {
    project_id: projectId,
    protection_mode: project.protection_mode,
    threshold_percentage: project.protection_threshold,
    allowed_resource_types: ['EC2', 'ECS'],
    allowlisted_resources: [],
    protected_resources: [],
  };

  return {
    project,
    policy,
    resources: resourcesRes.rows.map((r) => ({
      ...r,
      eligibility: classifyResourceProtectionEligibility(r, policy),
    })),
    actions: actionsRes.rows,
    disclaimer: AWS_BILLING_DISCLAIMER,
  };
}

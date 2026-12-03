import crypto from 'crypto';
import { query, withTransaction } from '../config/db.js';
import { config } from '../config/env.js';
import { AppError, asyncHandler } from '../utils/errors.js';
import {
  getIamOnboardingTemplates,
  validateAwsConnection,
  discoverAwsResources,
  fetchAwsCostExplorerData,
} from '../services/aws/awsService.js';
import { evaluateBudgetStatus, roundCurrency } from '../services/billing/budgetEngine.js';
import { evaluateBudgetGuard } from '../services/protection/budgetGuardService.js';

export const getOnboardingWizard = asyncHandler(async (req, res) => {
  const externalId = `${config.awsExternalIdPrefix}-${req.user.id.slice(0, 8)}`;
  const templates = getIamOnboardingTemplates(externalId);
  res.json({
    success: true,
    data: {
      externalId,
      defaultRegion: config.awsRegion,
      awsDemoModeEnabled: config.awsDemoMode,
      ...templates,
    },
  });
});

export const connectAws = asyncHandler(async (req, res) => {
  const { accountIdentifier, accountAlias, roleArn, externalIdReference, region, permissionsScope, validateLive } = req.body;

  let status = 'pending';
  let validationResult = null;
  let lastError = null;

  if (validateLive) {
    try {
      validationResult = await validateAwsConnection({
        roleArn,
        externalId: externalIdReference,
        region,
      });
      status = 'connected';
    } catch (err) {
      status = 'error';
      lastError = err.message;
    }
  }

  const connId = crypto.randomUUID();
  const inserted = await query(
    `INSERT INTO aws_connections (id, user_id, account_identifier, account_alias, role_arn, external_id_reference, region, connection_status, permissions_scope, is_demo, last_sync_at, last_error, sync_history)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, FALSE, $10, $11, $12::jsonb)
     RETURNING *`,
    [
      connId,
      req.user.id,
      accountIdentifier,
      accountAlias,
      roleArn,
      externalIdReference,
      region,
      status,
      permissionsScope,
      validationResult ? new Date() : null,
      lastError,
      JSON.stringify(
        validationResult ? [{ syncedAt: validationResult.validatedAt, status: 'validated', source: 'AWS_STS' }] : []
      ),
    ]
  );

  await query(
    `INSERT INTO audit_logs (id, user_id, action, details, is_demo)
     VALUES ($1, $2, 'AWS_CONNECTION_CREATED', $3, FALSE)`,
    [crypto.randomUUID(), req.user.id, JSON.stringify({ accountIdentifier, region, status, permissionsScope })]
  );

  res.status(201).json({
    success: true,
    data: {
      connection: inserted.rows[0],
      validationResult,
    },
  });
});

export const listConnections = asyncHandler(async (req, res) => {
  const conns = await query('SELECT * FROM aws_connections WHERE user_id = $1 ORDER BY created_at DESC', [req.user.id]);
  res.json({ success: true, data: { connections: conns.rows } });
});

export const syncAws = asyncHandler(async (req, res) => {
  const { connectionId } = req.body;
  const connRes = connectionId
    ? await query('SELECT * FROM aws_connections WHERE id = $1 AND user_id = $2', [connectionId, req.user.id])
    : await query('SELECT * FROM aws_connections WHERE user_id = $1 ORDER BY is_demo ASC, created_at DESC LIMIT 1', [req.user.id]);

  if (connRes.rows.length === 0) {
    throw new AppError('No AWS connection found for this user.', 404, 'AWS_CONNECTION_NOT_FOUND');
  }
  const conn = connRes.rows[0];

  if (conn.is_demo) {
    const syncEntry = {
      syncedAt: new Date().toISOString(),
      status: 'demo_refreshed',
      source: 'DEMO_SIMULATION',
      note: 'Demo sandbox telemetry refreshed. Connect a live IAM Role ARN for real AWS Cost Explorer sync.',
    };
    const nextHistory = [syncEntry, ...(Array.isArray(conn.sync_history) ? conn.sync_history : [])].slice(0, 15);
    await query('UPDATE aws_connections SET last_sync_at = NOW(), sync_history = $1::jsonb WHERE id = $2', [
      JSON.stringify(nextHistory),
      conn.id,
    ]);
    return res.json({
      success: true,
      data: {
        isDemo: true,
        syncEntry,
        message: 'Demo telemetry refreshed (simulated data).',
      },
    });
  }

  // Live AWS Sync via STS AssumeRole
  try {
    const end = new Date();
    const start = new Date(end.getUTCFullYear(), end.getUTCMonth(), 1);
    const startDate = start.toISOString().slice(0, 10);
    const endDate = end.toISOString().slice(0, 10);

    const [resources, costData] = await Promise.all([
      discoverAwsResources({ roleArn: conn.role_arn, externalId: conn.external_id_reference, region: conn.region }),
      fetchAwsCostExplorerData({ roleArn: conn.role_arn, externalId: conn.external_id_reference, region: conn.region, startDate, endDate }),
    ]);

    const userProjects = (await query('SELECT * FROM projects WHERE user_id = $1 AND is_demo = FALSE', [req.user.id])).rows;

    await withTransaction(async (client) => {
      for (const r of resources) {
        const matchedProject =
          userProjects.find((p) => {
            const tagProject = r.tags?.Project || r.tags?.project;
            return tagProject && tagProject.toLowerCase() === p.name.toLowerCase();
          }) || userProjects[0];

        if (matchedProject) {
          await client.query(
            `INSERT INTO project_resources (id, project_id, aws_connection_id, resource_identifier, resource_name, resource_type, region, tags, lifecycle_status, utilization_metrics, is_demo, last_seen_at)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9, $10::jsonb, FALSE, NOW())
             ON CONFLICT (project_id, resource_identifier) DO UPDATE
             SET lifecycle_status = EXCLUDED.lifecycle_status, utilization_metrics = EXCLUDED.utilization_metrics, tags = EXCLUDED.tags, last_seen_at = NOW()`,
            [
              crypto.randomUUID(),
              matchedProject.id,
              conn.id,
              r.resourceIdentifier,
              r.resourceName,
              r.resourceType,
              r.region,
              JSON.stringify(r.tags || {}),
              r.lifecycleStatus,
              JSON.stringify(r.utilizationMetrics || {}),
            ]
          );
        }
      }

      const defaultProjectId = userProjects[0]?.id || null;
      for (const c of costData.records) {
        await client.query(
          `INSERT INTO cost_records (id, project_id, aws_service, usage_date, actual_cost, currency, data_source, is_estimated)
           VALUES ($1, $2, $3, $4, $5, $6, 'cost_explorer', $7)`,
          [crypto.randomUUID(), defaultProjectId, c.awsService, c.usageDate, c.actualCost, c.currency, c.isEstimated]
        );
      }

      const syncEntry = {
        syncedAt: costData.syncedAt,
        status: 'synced',
        resourcesDiscovered: resources.length,
        costRecordsImported: costData.records.length,
        source: 'AWS_COST_EXPLORER',
      };
      const nextHistory = [syncEntry, ...(Array.isArray(conn.sync_history) ? conn.sync_history : [])].slice(0, 15);
      await client.query(
        `UPDATE aws_connections SET connection_status = 'connected', last_sync_at = NOW(), last_error = NULL, sync_history = $1::jsonb WHERE id = $2`,
        [JSON.stringify(nextHistory), conn.id]
      );
    });

    return res.json({
      success: true,
      data: {
        isDemo: false,
        resourcesDiscovered: resources.length,
        costRecordsImported: costData.records.length,
        freshnessNote: costData.freshnessNote,
      },
    });
  } catch (err) {
    await query(`UPDATE aws_connections SET connection_status = 'error', last_error = $1 WHERE id = $2`, [err.message, conn.id]);
    await query(
      `INSERT INTO notifications (id, user_id, title, description, severity, category)
       VALUES ($1, $2, 'AWS Sync Error', $3, 'critical', 'aws_error')`,
      [crypto.randomUUID(), req.user.id, err.message]
    );
    throw new AppError(`AWS sync failed: ${err.message}`, 502, 'AWS_SYNC_FAILED');
  }
});

export const listResources = asyncHandler(async (req, res) => {
  const rows = await query(
    `SELECT pr.*, p.name AS project_name, p.is_demo AS project_is_demo
     FROM project_resources pr
     JOIN projects p ON p.id = pr.project_id
     WHERE p.user_id = $1
     ORDER BY pr.estimated_monthly_cost DESC`,
    [req.user.id]
  );
  res.json({ success: true, data: { resources: rows.rows } });
});

export const listCosts = asyncHandler(async (req, res) => {
  const rows = await query(
    `SELECT cr.*, p.name AS project_name
     FROM cost_records cr
     LEFT JOIN projects p ON p.id = cr.project_id
     WHERE (p.user_id = $1 OR cr.project_id IS NULL)
     ORDER BY cr.usage_date DESC`,
    [req.user.id]
  );
  res.json({ success: true, data: { costRecords: rows.rows } });
});

/**
 * DEMO ONLY: Simulates a cloud spending spike on a demo project to demonstrate
 * 75%, 90%, 100%, 120%, and >130% budget thresholds & Budget Guard evaluation.
 */
export const simulateDemoSpend = asyncHandler(async (req, res) => {
  const { projectId, targetPercentage, addAmount } = req.body;

  const projRes = await query('SELECT * FROM projects WHERE id = $1 AND user_id = $2', [projectId, req.user.id]);
  if (projRes.rows.length === 0) throw new AppError('Project not found.', 404, 'PROJECT_NOT_FOUND');
  const project = projRes.rows[0];

  if (!project.is_demo) {
    throw new AppError('Spend simulation is restricted strictly to DEMO projects.', 403, 'DEMO_ONLY_ACTION');
  }

  const costRes = await query('SELECT COALESCE(SUM(actual_cost), 0) AS total FROM cost_records WHERE project_id = $1', [projectId]);
  const currentSpend = Number(costRes.rows[0].total || 0);
  const budget = Number(project.monthly_budget);

  let delta = 0;
  if (targetPercentage !== undefined) {
    const targetSpend = roundCurrency((budget * targetPercentage) / 100);
    delta = roundCurrency(Math.max(0.5, targetSpend - currentSpend));
  } else {
    delta = roundCurrency(addAmount || 10);
  }

  const today = new Date().toISOString().slice(0, 10);
  await query(
    `INSERT INTO cost_records (id, project_id, resource_identifier, aws_service, usage_date, actual_cost, currency, data_source, is_estimated)
     VALUES ($1, $2, 'demo-spike-simulator', 'Amazon EC2 (Demo Simulation)', $3, $4, $5, 'demo', FALSE)`,
    [crypto.randomUUID(), projectId, today, delta, project.currency]
  );

  const newSpend = roundCurrency(currentSpend + delta);
  const evalResult = evaluateBudgetStatus({
    monthlyBudget: budget,
    actualSpend: newSpend,
    currency: project.currency,
    protectionThreshold: Number(project.protection_threshold),
    warningThresholds: project.warning_thresholds,
    isProtectedMode: project.status === 'protected',
  });

  await query(`UPDATE projects SET status = $1, updated_at = NOW() WHERE id = $2`, [evalResult.projectStatus, projectId]);

  await query(
    `INSERT INTO audit_logs (id, user_id, project_id, action, details, is_demo)
     VALUES ($1, $2, $3, 'DEMO_SPEND_SIMULATED', $4, TRUE)`,
    [crypto.randomUUID(), req.user.id, projectId, JSON.stringify({ addedCost: delta, newTotalSpend: newSpend, percentage: evalResult.percentageConsumed })]
  );

  // Evaluate Budget Guard automatically so threshold alerts & protection triggers run
  const guardResult = await evaluateBudgetGuard({ projectId, userId: req.user.id });

  res.json({
    success: true,
    data: {
      isDemoSimulation: true,
      addedCost: delta,
      newTotalSpend: newSpend,
      evaluation: evalResult,
      guardResult,
    },
  });
});

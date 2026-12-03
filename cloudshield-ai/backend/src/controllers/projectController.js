import crypto from 'crypto';
import { query, withTransaction } from '../config/db.js';
import { AppError, asyncHandler } from '../utils/errors.js';
import { aggregateCostRecords, evaluateBudgetStatus, roundCurrency } from '../services/billing/budgetEngine.js';
import { calculateProjectForecast } from '../services/forecasting/forecastService.js';
import { detectForgottenResources } from '../services/optimisation/forgottenResourceDetector.js';

async function loadProjectWithTelemetry(projectRow) {
  const [costRes, resRes, findingsRes, alertsRes] = await Promise.all([
    query('SELECT * FROM cost_records WHERE project_id = $1 ORDER BY usage_date ASC', [projectRow.id]),
    query('SELECT * FROM project_resources WHERE project_id = $1 ORDER BY estimated_monthly_cost DESC', [projectRow.id]),
    query(`SELECT * FROM optimization_findings WHERE project_id = $1 ORDER BY created_at DESC`, [projectRow.id]),
    query(`SELECT * FROM budget_alerts WHERE project_id = $1 ORDER BY created_at DESC LIMIT 10`, [projectRow.id]),
  ]);

  const agg = aggregateCostRecords(costRes.rows, projectRow.currency);
  const evaluation = evaluateBudgetStatus({
    monthlyBudget: Number(projectRow.monthly_budget),
    actualSpend: agg.totalCombinedSpend,
    currency: projectRow.currency,
    protectionThreshold: Number(projectRow.protection_threshold),
    warningThresholds: projectRow.warning_thresholds,
    isProtectedMode: projectRow.status === 'protected',
  });
  const forecast = calculateProjectForecast({
    monthlyBudget: Number(projectRow.monthly_budget),
    actualSpend: agg.totalCombinedSpend,
    dailyHistory: agg.dailyHistory,
  });

  const potentialSavings = roundCurrency(
    findingsRes.rows.filter((f) => f.status === 'open').reduce((s, f) => s + Number(f.estimated_savings), 0)
  );

  return {
    ...projectRow,
    monthly_budget: Number(projectRow.monthly_budget),
    protection_threshold: Number(projectRow.protection_threshold),
    telemetry: {
      ...evaluation,
      totalActualSpend: agg.totalActualSpend,
      totalEstimatedSpend: agg.totalEstimatedSpend,
      forecastMonthlySpend: forecast.forecastMonthlySpend,
      dailyAverageSpend: forecast.dailyAverageSpend,
      estimatedExhaustionDate: forecast.estimatedExhaustionDate,
      resourceCount: resRes.rows.length,
      runningResourceCount: resRes.rows.filter((r) => r.lifecycle_status === 'running').length,
      stoppedResourceCount: resRes.rows.filter((r) => r.lifecycle_status === 'stopped').length,
      openFindingsCount: findingsRes.rows.filter((f) => f.status === 'open').length,
      potentialSavings,
      activeAlertsCount: alertsRes.rows.filter((a) => a.status === 'active').length,
    },
  };
}

export const listProjects = asyncHandler(async (req, res) => {
  const projRes = await query('SELECT * FROM projects WHERE user_id = $1 ORDER BY created_at ASC', [req.user.id]);
  const enriched = await Promise.all(projRes.rows.map(loadProjectWithTelemetry));
  res.json({ success: true, data: { projects: enriched } });
});

export const createProject = asyncHandler(async (req, res) => {
  const {
    name,
    description,
    monthlyBudget,
    currency,
    environment,
    criticality,
    protectionMode,
    protectionThreshold,
    tags,
    awsConnectionId,
  } = req.body;

  const created = await withTransaction(async (client) => {
    const projectId = crypto.randomUUID();
    const projRes = await client.query(
      `INSERT INTO projects
       (id, user_id, aws_connection_id, name, description, monthly_budget, currency, environment, criticality, protection_mode, protection_threshold, tags, status, is_demo)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12::jsonb, 'healthy', FALSE)
       RETURNING *`,
      [
        projectId,
        req.user.id,
        awsConnectionId || null,
        name,
        description,
        monthlyBudget,
        currency.toUpperCase(),
        environment,
        criticality,
        protectionMode,
        protectionThreshold,
        JSON.stringify(tags || {}),
      ]
    );

    await client.query(
      `INSERT INTO protection_policies (id, project_id, protection_mode, threshold_percentage, auto_action_enabled)
       VALUES ($1, $2, $3, $4, $5)`,
      [crypto.randomUUID(), projectId, protectionMode, protectionThreshold, protectionMode === 'autonomous']
    );

    await client.query(
      `INSERT INTO budget_history (id, project_id, old_budget, new_budget, reason, approved_by)
       VALUES ($1, $2, 0, $3, 'Initial project budget allocation', $4)`,
      [crypto.randomUUID(), projectId, monthlyBudget, req.user.id]
    );

    await client.query(
      `INSERT INTO audit_logs (id, user_id, project_id, action, details, is_demo)
       VALUES ($1, $2, $3, 'PROJECT_CREATED', $4, FALSE)`,
      [crypto.randomUUID(), req.user.id, projectId, JSON.stringify({ name, monthlyBudget, environment, criticality })]
    );

    return projRes.rows[0];
  });

  const enriched = await loadProjectWithTelemetry(created);
  res.status(201).json({ success: true, data: { project: enriched } });
});

export const getProject = asyncHandler(async (req, res) => {
  const projRes = await query('SELECT * FROM projects WHERE id = $1 AND user_id = $2', [req.params.id, req.user.id]);
  if (projRes.rows.length === 0) throw new AppError('Project not found.', 404, 'PROJECT_NOT_FOUND');

  const project = await loadProjectWithTelemetry(projRes.rows[0]);
  const [resourcesRes, findingsRes, actionsRes, historyRes, policyRes] = await Promise.all([
    query('SELECT * FROM project_resources WHERE project_id = $1 ORDER BY estimated_monthly_cost DESC', [project.id]),
    query('SELECT * FROM optimization_findings WHERE project_id = $1 ORDER BY created_at DESC', [project.id]),
    query('SELECT * FROM resource_actions WHERE project_id = $1 ORDER BY created_at DESC LIMIT 25', [project.id]),
    query('SELECT * FROM budget_history WHERE project_id = $1 ORDER BY created_at DESC', [project.id]),
    query('SELECT * FROM protection_policies WHERE project_id = $1', [project.id]),
  ]);

  res.json({
    success: true,
    data: {
      project,
      resources: resourcesRes.rows,
      findings: findingsRes.rows,
      actions: actionsRes.rows,
      budgetHistory: historyRes.rows,
      protectionPolicy: policyRes.rows[0] || null,
    },
  });
});

export const updateProject = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const existingRes = await query('SELECT * FROM projects WHERE id = $1 AND user_id = $2', [id, req.user.id]);
  if (existingRes.rows.length === 0) throw new AppError('Project not found.', 404, 'PROJECT_NOT_FOUND');
  const existing = existingRes.rows[0];

  const { name, description, environment, criticality, protectionMode, protectionThreshold, tags, monthlyBudget } = req.body;

  const updated = await withTransaction(async (client) => {
    const updRes = await client.query(
      `UPDATE projects
       SET name = COALESCE($1, name),
           description = COALESCE($2, description),
           environment = COALESCE($3, environment),
           criticality = COALESCE($4, criticality),
           protection_mode = COALESCE($5, protection_mode),
           protection_threshold = COALESCE($6, protection_threshold),
           tags = COALESCE($7::jsonb, tags),
           monthly_budget = COALESCE($8, monthly_budget),
           updated_at = NOW()
       WHERE id = $9 AND user_id = $10
       RETURNING *`,
      [
        name ?? null,
        description ?? null,
        environment ?? null,
        criticality ?? null,
        protectionMode ?? null,
        protectionThreshold ?? null,
        tags ? JSON.stringify(tags) : null,
        monthlyBudget ?? null,
        id,
        req.user.id,
      ]
    );

    if (protectionMode || protectionThreshold) {
      await client.query(
        `UPDATE protection_policies
         SET protection_mode = COALESCE($1, protection_mode),
             threshold_percentage = COALESCE($2, threshold_percentage),
             auto_action_enabled = COALESCE($3, auto_action_enabled),
             updated_at = NOW()
         WHERE project_id = $4`,
        [
          protectionMode ?? null,
          protectionThreshold ?? null,
          protectionMode ? protectionMode === 'autonomous' : null,
          id,
        ]
      );
    }

    if (monthlyBudget !== undefined && Number(monthlyBudget) !== Number(existing.monthly_budget)) {
      await client.query(
        `INSERT INTO budget_history (id, project_id, old_budget, new_budget, reason, approved_by)
         VALUES ($1, $2, $3, $4, 'Updated via project settings', $5)`,
        [crypto.randomUUID(), id, existing.monthly_budget, monthlyBudget, req.user.id]
      );
    }

    await client.query(
      `INSERT INTO audit_logs (id, user_id, project_id, action, details, is_demo)
       VALUES ($1, $2, $3, 'PROJECT_UPDATED', $4, $5)`,
      [crypto.randomUUID(), req.user.id, id, JSON.stringify(req.body), existing.is_demo]
    );

    return updRes.rows[0];
  });

  const enriched = await loadProjectWithTelemetry(updated);
  res.json({ success: true, data: { project: enriched } });
});

export const deleteProject = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const existingRes = await query('SELECT * FROM projects WHERE id = $1 AND user_id = $2', [id, req.user.id]);
  if (existingRes.rows.length === 0) throw new AppError('Project not found.', 404, 'PROJECT_NOT_FOUND');

  await withTransaction(async (client) => {
    await client.query(
      `INSERT INTO audit_logs (id, user_id, action, details, is_demo)
       VALUES ($1, $2, 'PROJECT_DELETED', $3, $4)`,
      [crypto.randomUUID(), req.user.id, JSON.stringify({ deletedProjectId: id, name: existingRes.rows[0].name }), existingRes.rows[0].is_demo]
    );
    await client.query('DELETE FROM projects WHERE id = $1 AND user_id = $2', [id, req.user.id]);
  });

  res.json({ success: true, data: { deleted: true, id } });
});

export const getBudget = asyncHandler(async (req, res) => {
  const projRes = await query('SELECT * FROM projects WHERE id = $1 AND user_id = $2', [req.params.id, req.user.id]);
  if (projRes.rows.length === 0) throw new AppError('Project not found.', 404, 'PROJECT_NOT_FOUND');
  const project = projRes.rows[0];

  const costRes = await query('SELECT * FROM cost_records WHERE project_id = $1', [project.id]);
  const agg = aggregateCostRecords(costRes.rows, project.currency);
  const evaluation = evaluateBudgetStatus({
    monthlyBudget: Number(project.monthly_budget),
    actualSpend: agg.totalCombinedSpend,
    currency: project.currency,
    protectionThreshold: Number(project.protection_threshold),
    warningThresholds: project.warning_thresholds,
    isProtectedMode: project.status === 'protected',
  });

  res.json({ success: true, data: { budget: evaluation, warningThresholds: project.warning_thresholds } });
});

export const updateBudget = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const { monthlyBudget, reason, isTemporaryException, exceptionExpiresAt, warningThresholds } = req.body;

  const projRes = await query('SELECT * FROM projects WHERE id = $1 AND user_id = $2', [id, req.user.id]);
  if (projRes.rows.length === 0) throw new AppError('Project not found.', 404, 'PROJECT_NOT_FOUND');
  const project = projRes.rows[0];

  const updated = await withTransaction(async (client) => {
    const costRes = await client.query('SELECT * FROM cost_records WHERE project_id = $1', [id]);
    const actualSpend = roundCurrency(costRes.rows.reduce((s, r) => s + Number(r.actual_cost), 0));
    const evalNext = evaluateBudgetStatus({
      monthlyBudget,
      actualSpend,
      currency: project.currency,
      protectionThreshold: Number(project.protection_threshold),
      warningThresholds: warningThresholds || project.warning_thresholds,
      isProtectedMode: project.status === 'protected',
    });

    const upd = await client.query(
      `UPDATE projects
       SET monthly_budget = $1,
           warning_thresholds = COALESCE($2::jsonb, warning_thresholds),
           status = CASE WHEN status = 'protected' THEN 'protected' ELSE $3 END,
           updated_at = NOW()
       WHERE id = $4
       RETURNING *`,
      [monthlyBudget, warningThresholds ? JSON.stringify(warningThresholds) : null, evalNext.projectStatus, id]
    );

    await client.query(
      `INSERT INTO budget_history (id, project_id, old_budget, new_budget, reason, is_temporary_exception, exception_expires_at, approved_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [
        crypto.randomUUID(),
        id,
        project.monthly_budget,
        monthlyBudget,
        reason,
        Boolean(isTemporaryException),
        exceptionExpiresAt || null,
        req.user.id,
      ]
    );

    await client.query(
      `INSERT INTO audit_logs (id, user_id, project_id, action, details, is_demo)
       VALUES ($1, $2, $3, 'BUDGET_REVISED', $4, $5)`,
      [
        crypto.randomUUID(),
        req.user.id,
        id,
        JSON.stringify({ oldBudget: Number(project.monthly_budget), newBudget: monthlyBudget, reason, isTemporaryException }),
        project.is_demo,
      ]
    );

    return { project: upd.rows[0], evaluation: evalNext };
  });

  res.json({ success: true, data: updated });
});

export const getCosts = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const { startDate, endDate } = req.query;

  const projRes = await query('SELECT * FROM projects WHERE id = $1 AND user_id = $2', [id, req.user.id]);
  if (projRes.rows.length === 0) throw new AppError('Project not found.', 404, 'PROJECT_NOT_FOUND');
  const project = projRes.rows[0];

  let sql = 'SELECT * FROM cost_records WHERE project_id = $1';
  const params = [id];
  if (startDate) {
    params.push(startDate);
    sql += ` AND usage_date >= $${params.length}`;
  }
  if (endDate) {
    params.push(endDate);
    sql += ` AND usage_date <= $${params.length}`;
  }
  sql += ' ORDER BY usage_date ASC';

  const costRes = await query(sql, params);
  const agg = aggregateCostRecords(costRes.rows, project.currency);

  // Also check user-wide unallocated costs
  const unallocRes = await query(
    `SELECT COALESCE(SUM(actual_cost), 0) AS unallocated_total
     FROM cost_records
     WHERE project_id IS NULL`
  );

  res.json({
    success: true,
    data: {
      isDemoData: project.is_demo,
      currency: project.currency,
      ...agg,
      unallocatedSpending: roundCurrency(unallocRes.rows[0]?.unallocated_total || 0),
      records: costRes.rows,
    },
  });
});

export const getForecast = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const projRes = await query('SELECT * FROM projects WHERE id = $1 AND user_id = $2', [id, req.user.id]);
  if (projRes.rows.length === 0) throw new AppError('Project not found.', 404, 'PROJECT_NOT_FOUND');
  const project = projRes.rows[0];

  const costRes = await query('SELECT * FROM cost_records WHERE project_id = $1 ORDER BY usage_date ASC', [id]);
  const agg = aggregateCostRecords(costRes.rows, project.currency);
  const forecast = calculateProjectForecast({
    monthlyBudget: Number(project.monthly_budget),
    actualSpend: agg.totalCombinedSpend,
    dailyHistory: agg.dailyHistory,
  });

  res.json({ success: true, data: { forecast } });
});

export const getBudgetHistory = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const projRes = await query('SELECT id FROM projects WHERE id = $1 AND user_id = $2', [id, req.user.id]);
  if (projRes.rows.length === 0) throw new AppError('Project not found.', 404, 'PROJECT_NOT_FOUND');

  const histRes = await query('SELECT * FROM budget_history WHERE project_id = $1 ORDER BY created_at DESC', [id]);
  res.json({ success: true, data: { history: histRes.rows } });
});

export const scanProjectFindings = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const projRes = await query('SELECT * FROM projects WHERE id = $1 AND user_id = $2', [id, req.user.id]);
  if (projRes.rows.length === 0) throw new AppError('Project not found.', 404, 'PROJECT_NOT_FOUND');
  const project = projRes.rows[0];

  const resourcesRes = await query('SELECT * FROM project_resources WHERE project_id = $1', [id]);
  const detected = detectForgottenResources({ project, resources: resourcesRes.rows });

  res.json({ success: true, data: { detected } });
});

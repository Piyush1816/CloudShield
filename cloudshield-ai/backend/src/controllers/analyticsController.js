import { query, getDbStatus } from '../config/db.js';
import { asyncHandler, AppError } from '../utils/errors.js';
import { aggregateCostRecords, evaluateBudgetStatus, roundCurrency } from '../services/billing/budgetEngine.js';
import { calculateProjectForecast } from '../services/forecasting/forecastService.js';
import { analyzeCrossProjectBlastRadius } from '../services/analytics/blastRadiusService.js';

export const getOverview = asyncHandler(async (req, res) => {
  const projRes = await query('SELECT * FROM projects WHERE user_id = $1 ORDER BY created_at ASC', [req.user.id]);
  const projects = projRes.rows;

  let totalBudget = 0;
  let totalActualSpend = 0;
  let totalForecastSpend = 0;
  let warningCount = 0;
  let criticalCount = 0;
  let protectedCount = 0;

  const projectSummaries = [];

  for (const p of projects) {
    const costRes = await query('SELECT * FROM cost_records WHERE project_id = $1 ORDER BY usage_date ASC', [p.id]);
    const agg = aggregateCostRecords(costRes.rows, p.currency);
    const evalRes = evaluateBudgetStatus({
      monthlyBudget: Number(p.monthly_budget),
      actualSpend: agg.totalCombinedSpend,
      currency: p.currency,
      protectionThreshold: Number(p.protection_threshold),
      warningThresholds: p.warning_thresholds,
      isProtectedMode: p.status === 'protected',
    });
    const forecast = calculateProjectForecast({
      monthlyBudget: Number(p.monthly_budget),
      actualSpend: agg.totalCombinedSpend,
      dailyHistory: agg.dailyHistory,
    });

    totalBudget += Number(p.monthly_budget);
    totalActualSpend += agg.totalCombinedSpend;
    totalForecastSpend += forecast.forecastMonthlySpend;

    if (evalRes.projectStatus === 'protected') protectedCount++;
    else if (evalRes.projectStatus === 'critical') criticalCount++;
    else if (evalRes.projectStatus === 'warning') warningCount++;

    projectSummaries.push({
      id: p.id,
      name: p.name,
      environment: p.environment,
      criticality: p.criticality,
      status: evalRes.projectStatus,
      isDemo: p.is_demo,
      monthlyBudget: evalRes.monthlyBudget,
      actualSpend: evalRes.actualSpend,
      percentageConsumed: evalRes.percentageConsumed,
      forecastMonthlySpend: forecast.forecastMonthlySpend,
    });
  }

  const savingsRes = await query(
    `SELECT COALESCE(SUM(f.estimated_savings), 0) AS total_savings
     FROM optimization_findings f
     JOIN projects p ON p.id = f.project_id
     WHERE p.user_id = $1 AND f.status IN ('open', 'approved')`,
    [req.user.id]
  );

  const notifRes = await query(
    `SELECT * FROM notifications WHERE user_id = $1 ORDER BY created_at DESC LIMIT 8`,
    [req.user.id]
  );

  const unallocRes = await query(`SELECT COALESCE(SUM(actual_cost), 0) AS total FROM cost_records WHERE project_id IS NULL`);

  res.json({
    success: true,
    data: {
      databaseStatus: getDbStatus(),
      totalMonthlyBudget: roundCurrency(totalBudget),
      totalActualSpend: roundCurrency(totalActualSpend),
      totalForecastSpend: roundCurrency(totalForecastSpend),
      unallocatedSpending: roundCurrency(unallocRes.rows[0]?.total || 0),
      projectCount: projects.length,
      warningProjectsCount: warningCount,
      criticalProjectsCount: criticalCount,
      protectedProjectsCount: protectedCount,
      estimatedOptimizationSavings: roundCurrency(savingsRes.rows[0]?.total_savings || 0),
      hasDemoProjects: projects.some((p) => p.is_demo),
      hasLiveProjects: projects.some((p) => !p.is_demo),
      projectSummaries,
      recentNotifications: notifRes.rows,
    },
  });
});

export const getProjectComparison = asyncHandler(async (req, res) => {
  const projRes = await query('SELECT * FROM projects WHERE user_id = $1 ORDER BY created_at ASC', [req.user.id]);
  const comparison = [];
  for (const p of projRes.rows) {
    const costRes = await query('SELECT * FROM cost_records WHERE project_id = $1', [p.id]);
    const agg = aggregateCostRecords(costRes.rows, p.currency);
    const forecast = calculateProjectForecast({
      monthlyBudget: Number(p.monthly_budget),
      actualSpend: agg.totalCombinedSpend,
      dailyHistory: agg.dailyHistory,
    });
    comparison.push({
      id: p.id,
      name: p.name,
      budget: Number(p.monthly_budget),
      actual: agg.totalCombinedSpend,
      forecast: forecast.forecastMonthlySpend,
      status: p.status,
      isDemo: p.is_demo,
    });
  }
  res.json({ success: true, data: { comparison } });
});

export const getBlastRadius = asyncHandler(async (req, res) => {
  const graph = await analyzeCrossProjectBlastRadius(req.user.id);
  res.json({ success: true, data: graph });
});

export const getNotifications = asyncHandler(async (req, res) => {
  const rows = await query('SELECT * FROM notifications WHERE user_id = $1 ORDER BY created_at DESC LIMIT 50', [req.user.id]);
  res.json({ success: true, data: { notifications: rows.rows } });
});

export const markNotificationRead = asyncHandler(async (req, res) => {
  const upd = await query(
    `UPDATE notifications SET read_status = TRUE WHERE id = $1 AND user_id = $2 RETURNING *`,
    [req.params.id, req.user.id]
  );
  if (upd.rows.length === 0) throw new AppError('Notification not found.', 404, 'NOTIFICATION_NOT_FOUND');
  res.json({ success: true, data: { notification: upd.rows[0] } });
});

export const getAuditLogs = asyncHandler(async (req, res) => {
  const rows = await query(
    `SELECT al.*, p.name AS project_name
     FROM audit_logs al
     LEFT JOIN projects p ON p.id = al.project_id
     WHERE al.user_id = $1
     ORDER BY al.created_at DESC
     LIMIT 100`,
    [req.user.id]
  );
  res.json({ success: true, data: { auditLogs: rows.rows } });
});

export const exportCsvReport = asyncHandler(async (req, res) => {
  const projRes = await query('SELECT * FROM projects WHERE user_id = $1 ORDER BY created_at ASC', [req.user.id]);
  const lines = ['Project,Environment,Criticality,Status,DataMode,MonthlyBudget,ActualSpend,UtilizationPct,Currency'];

  for (const p of projRes.rows) {
    const costRes = await query('SELECT * FROM cost_records WHERE project_id = $1', [p.id]);
    const actual = roundCurrency(costRes.rows.reduce((s, r) => s + Number(r.actual_cost), 0));
    const pct = roundCurrency((actual / Number(p.monthly_budget)) * 100);
    lines.push(
      `"${p.name.replace(/"/g, '""')}",${p.environment},${p.criticality},${p.status},${p.is_demo ? 'DEMO' : 'LIVE'},${p.monthly_budget},${actual},${pct}%,${p.currency}`
    );
  }

  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="cloudshield-monthly-report.csv"');
  res.send(lines.join('\n'));
});

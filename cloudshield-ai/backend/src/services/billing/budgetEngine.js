import { AppError } from '../../utils/errors.js';

export const DEFAULT_THRESHOLDS = [50, 75, 90, 100, 120, 130];

export function roundCurrency(value) {
  return Math.round((Number(value) + Number.EPSILON) * 100) / 100;
}

/**
 * Deterministic budget evaluation engine.
 * Never treats forecast expenditure as actual expenditure.
 */
export function evaluateBudgetStatus({
  monthlyBudget,
  actualSpend,
  currency = 'USD',
  costCurrency = 'USD',
  protectionThreshold = 130,
  warningThresholds = DEFAULT_THRESHOLDS,
  isProtectedMode = false,
}) {
  if (monthlyBudget === undefined || monthlyBudget === null || Number.isNaN(Number(monthlyBudget))) {
    throw new AppError('Monthly budget is required and must be a valid number.', 400, 'INVALID_BUDGET');
  }

  const budget = Number(monthlyBudget);
  const spend = Number(actualSpend ?? 0);
  const protThreshold = Number(protectionThreshold ?? 130);

  if (budget <= 0) {
    throw new AppError('Monthly budget must be greater than zero.', 400, 'INVALID_BUDGET');
  }
  if (Number.isNaN(spend) || spend < 0) {
    throw new AppError('Actual expenditure cannot be negative or invalid.', 400, 'INVALID_SPEND');
  }
  if (currency && costCurrency && currency.toUpperCase() !== costCurrency.toUpperCase()) {
    throw new AppError(
      `Currency mismatch: project uses ${currency} but cost record uses ${costCurrency}.`,
      400,
      'CURRENCY_MISMATCH'
    );
  }

  const percentageConsumed = roundCurrency((spend / budget) * 100);
  const remainingBudget = roundCurrency(budget - spend);
  const overBudgetAmount = spend > budget ? roundCurrency(spend - budget) : 0;

  const sortedThresholds = [...new Set([...warningThresholds.map(Number), protThreshold])].sort((a, b) => a - b);
  const triggeredAlerts = [];

  for (const t of sortedThresholds) {
    if (t === protThreshold) {
      if (percentageConsumed >= protThreshold) {
        triggeredAlerts.push({
          threshold: t,
          alertType: percentageConsumed > protThreshold ? 'protection_exceeded' : 'protection_threshold_reached',
          severity: 'critical',
          message:
            percentageConsumed > protThreshold
              ? `Actual spend ($${roundCurrency(spend)}) strictly exceeded ${protThreshold}% protection threshold ($${roundCurrency((budget * protThreshold) / 100)}).`
              : `Actual spend ($${roundCurrency(spend)}) reached ${protThreshold}% protection threshold.`,
        });
      }
    } else if (percentageConsumed >= t) {
      let alertType = 'informational';
      let severity = 'info';
      let label = 'Informational';
      if (t >= 120) {
        alertType = 'critical_investigation';
        severity = 'critical';
        label = 'Critical investigation';
      } else if (t >= 100) {
        alertType = 'budget_exhausted';
        severity = 'critical';
        label = 'Budget exhausted';
      } else if (t >= 90) {
        alertType = 'high_priority_warning';
        severity = 'warning';
        label = 'High-priority warning';
      } else if (t >= 75) {
        alertType = 'early_warning';
        severity = 'warning';
        label = 'Early warning';
      }
      triggeredAlerts.push({
        threshold: t,
        alertType,
        severity,
        message: `${label}: actual spend reached ${percentageConsumed}% of $${roundCurrency(budget)} budget.`,
      });
    }
  }

  const protectionThresholdReached = percentageConsumed >= protThreshold;
  // Strictly greater than protection threshold (e.g., > 130%) triggers automated guard evaluation
  const protectionTriggered = percentageConsumed > protThreshold;

  let projectStatus = 'healthy';
  if (isProtectedMode) {
    projectStatus = 'protected';
  } else if (percentageConsumed >= 100) {
    projectStatus = 'critical';
  } else if (percentageConsumed >= 75) {
    projectStatus = 'warning';
  }

  const highestAlert = triggeredAlerts.length > 0 ? triggeredAlerts[triggeredAlerts.length - 1] : null;

  return {
    currency: currency.toUpperCase(),
    monthlyBudget: roundCurrency(budget),
    actualSpend: roundCurrency(spend),
    remainingBudget,
    overBudgetAmount,
    percentageConsumed,
    protectionThreshold: protThreshold,
    protectionThresholdReached,
    protectionTriggered,
    projectStatus,
    highestAlert,
    triggeredAlerts,
  };
}

/**
 * Aggregates cost records deterministically by service, resource, and day.
 */
export function aggregateCostRecords(records = [], projectCurrency = 'USD') {
  let totalActual = 0;
  let totalEstimated = 0;
  const byService = {};
  const byResource = {};
  const byDate = {};

  for (const rec of records) {
    const cost = Number(rec.actual_cost ?? rec.actualCost ?? 0);
    const recCurrency = (rec.currency || projectCurrency).toUpperCase();
    if (recCurrency !== projectCurrency.toUpperCase()) {
      throw new AppError(
        `Currency mismatch in cost record: expected ${projectCurrency}, received ${recCurrency}.`,
        400,
        'CURRENCY_MISMATCH'
      );
    }
    if (Number.isNaN(cost) || cost < 0) {
      throw new AppError('Invalid negative cost record detected.', 400, 'INVALID_SPEND');
    }

    if (rec.is_estimated || rec.isEstimated) {
      totalEstimated += cost;
    } else {
      totalActual += cost;
    }

    const service = rec.aws_service || rec.awsService || 'Other';
    byService[service] = roundCurrency((byService[service] || 0) + cost);

    const resId = rec.resource_identifier || rec.resourceIdentifier || 'unattributed';
    byResource[resId] = roundCurrency((byResource[resId] || 0) + cost);

    const dateKey =
      rec.usage_date instanceof Date
        ? rec.usage_date.toISOString().slice(0, 10)
        : String(rec.usage_date || rec.usageDate || '').slice(0, 10);
    if (dateKey) {
      byDate[dateKey] = roundCurrency((byDate[dateKey] || 0) + cost);
    }
  }

  const serviceBreakdown = Object.entries(byService)
    .map(([service, cost]) => ({ service, cost }))
    .sort((a, b) => b.cost - a.cost);

  const resourceBreakdown = Object.entries(byResource)
    .map(([resourceIdentifier, cost]) => ({ resourceIdentifier, cost }))
    .sort((a, b) => b.cost - a.cost);

  const dailyHistory = Object.entries(byDate)
    .map(([date, cost]) => ({ date, cost }))
    .sort((a, b) => a.date.localeCompare(b.date));

  return {
    totalActualSpend: roundCurrency(totalActual),
    totalEstimatedSpend: roundCurrency(totalEstimated),
    totalCombinedSpend: roundCurrency(totalActual + totalEstimated),
    serviceBreakdown,
    resourceBreakdown,
    dailyHistory,
  };
}

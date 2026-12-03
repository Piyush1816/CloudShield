import { roundCurrency } from '../billing/budgetEngine.js';

/**
 * Deterministic monthly expenditure forecast & budget exhaustion estimator.
 * Clearly separates actual spend from forecasted spend.
 */
export function calculateProjectForecast({
  monthlyBudget,
  actualSpend,
  dailyHistory = [],
  referenceDate = new Date(),
}) {
  const budget = Number(monthlyBudget);
  const actual = Number(actualSpend);

  const year = referenceDate.getUTCFullYear();
  const month = referenceDate.getUTCMonth();
  const daysInMonth = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  const elapsedDays = Math.max(1, referenceDate.getUTCDate());
  const remainingDays = Math.max(0, daysInMonth - elapsedDays);

  // Weighted recent burn rate if dailyHistory has at least 3 days, else simple daily average
  const simpleDailyAverage = actual / elapsedDays;
  let recentDailyAverage = simpleDailyAverage;

  if (dailyHistory.length >= 3) {
    const sorted = [...dailyHistory].sort((a, b) => a.date.localeCompare(b.date));
    const recentSlice = sorted.slice(-Math.min(7, sorted.length));
    const recentSum = recentSlice.reduce((acc, d) => acc + Number(d.cost || 0), 0);
    recentDailyAverage = recentSum / recentSlice.length;
  }

  // Blend 60% recent velocity + 40% month-to-date average for stability
  const effectiveDailyBurn = dailyHistory.length >= 3 ? recentDailyAverage * 0.6 + simpleDailyAverage * 0.4 : simpleDailyAverage;
  const projectedRemainingSpend = effectiveDailyBurn * remainingDays;
  const forecastMonthlySpend = roundCurrency(actual + projectedRemainingSpend);
  const forecastVariance = roundCurrency(forecastMonthlySpend - budget);
  const forecastPercentage = budget > 0 ? roundCurrency((forecastMonthlySpend / budget) * 100) : 0;

  let estimatedExhaustionDate = null;
  let daysUntilExhaustion = null;

  if (actual >= budget) {
    estimatedExhaustionDate = referenceDate.toISOString().slice(0, 10);
    daysUntilExhaustion = 0;
  } else if (effectiveDailyBurn > 0) {
    const remainingBudget = budget - actual;
    const daysToExhaust = Math.ceil(remainingBudget / effectiveDailyBurn);
    daysUntilExhaustion = daysToExhaust;
    const exhaustDate = new Date(referenceDate.getTime() + daysToExhaust * 24 * 60 * 60 * 1000);
    estimatedExhaustionDate = exhaustDate.toISOString().slice(0, 10);
  }

  // Build day-by-day projection curve for charting
  const projectionCurve = [];
  let cumulative = 0;
  const historyMap = new Map(dailyHistory.map((d) => [d.date, Number(d.cost || 0)]));

  for (let day = 1; day <= daysInMonth; day++) {
    const dStr = new Date(Date.UTC(year, month, day)).toISOString().slice(0, 10);
    if (day <= elapsedDays) {
      const daySpend = historyMap.get(dStr);
      cumulative += daySpend !== undefined ? daySpend : simpleDailyAverage;
      projectionCurve.push({
        date: dStr,
        day,
        actualCumulative: roundCurrency(Math.min(actual, cumulative)),
        forecastCumulative: null,
        budgetLine: roundCurrency(budget),
        protectionLine: roundCurrency(budget * 1.3),
      });
    } else {
      const projectedCum = actual + effectiveDailyBurn * (day - elapsedDays);
      projectionCurve.push({
        date: dStr,
        day,
        actualCumulative: null,
        forecastCumulative: roundCurrency(projectedCum),
        budgetLine: roundCurrency(budget),
        protectionLine: roundCurrency(budget * 1.3),
      });
    }
  }

  return {
    isForecast: true,
    elapsedDays,
    daysInMonth,
    remainingDays,
    dailyAverageSpend: roundCurrency(simpleDailyAverage),
    recentDailyBurnRate: roundCurrency(effectiveDailyBurn),
    forecastMonthlySpend,
    forecastVariance,
    forecastPercentage,
    willExceedBudget: forecastMonthlySpend > budget,
    willExceedProtectionThreshold: forecastMonthlySpend > budget * 1.3,
    estimatedExhaustionDate,
    daysUntilExhaustion,
    projectionCurve,
  };
}

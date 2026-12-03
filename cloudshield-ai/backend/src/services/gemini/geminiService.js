import { GoogleGenAI } from '@google/genai';
import { config } from '../../config/env.js';
import { redactSensitive } from '../../utils/errors.js';
import { roundCurrency } from '../billing/budgetEngine.js';

let client = null;

function getGeminiClient() {
  if (!config.geminiApiKey) return null;
  if (!client) {
    client = new GoogleGenAI({ apiKey: config.geminiApiKey });
  }
  return client;
}

/**
 * Builds a strictly project-scoped, redacted FinOps context payload for Gemini.
 * Never includes credentials, tokens, secrets, or other projects' private data.
 */
export function buildProjectAiContext({
  project,
  budgetEvaluation,
  forecast,
  resources = [],
  findings = [],
  actions = [],
  budgetHistory = [],
  serviceBreakdown = [],
}) {
  return redactSensitive({
    project: {
      id: project.id,
      name: project.name,
      environment: project.environment,
      criticality: project.criticality,
      status: project.status,
      protectionMode: project.protection_mode,
      protectionThreshold: Number(project.protection_threshold),
      isDemo: Boolean(project.is_demo),
      protectedReason: project.protected_reason || null,
    },
    financials: {
      currency: budgetEvaluation.currency,
      monthlyBudget: budgetEvaluation.monthlyBudget,
      actualSpend: budgetEvaluation.actualSpend,
      remainingBudget: budgetEvaluation.remainingBudget,
      percentageConsumed: budgetEvaluation.percentageConsumed,
      dailyAverageSpend: forecast.dailyAverageSpend,
      forecastMonthlySpend: forecast.forecastMonthlySpend,
      estimatedExhaustionDate: forecast.estimatedExhaustionDate,
      serviceBreakdown,
    },
    resources: resources.map((r) => ({
      identifier: r.resource_identifier,
      name: r.resource_name,
      type: r.resource_type,
      region: r.region,
      criticality: r.criticality,
      status: r.lifecycle_status,
      estimatedMonthlyCost: Number(r.estimated_monthly_cost),
      utilization: r.utilization_metrics,
    })),
    optimizationFindings: findings.map((f) => ({
      resourceIdentifier: f.resource_identifier,
      type: f.finding_type,
      problem: f.problem_summary,
      estimatedSavings: Number(f.estimated_savings),
      riskLevel: f.risk_level,
      status: f.status,
    })),
    recentActions: actions.slice(0, 10).map((a) => ({
      resourceIdentifier: a.resource_identifier,
      actionType: a.action_type,
      previousState: a.previous_state,
      requestedState: a.requested_state,
      executionStatus: a.execution_status,
      reason: a.reason,
      createdAt: a.created_at,
    })),
    budgetHistory: budgetHistory.slice(0, 5).map((h) => ({
      oldBudget: Number(h.old_budget),
      newBudget: Number(h.new_budget),
      reason: h.reason,
      createdAt: h.created_at,
    })),
  });
}

function deterministicFallbackChat(userMessage, ctx) {
  const q = userMessage.toLowerCase();
  const { project, financials, resources, optimizationFindings, recentActions } = ctx;
  const topService = financials.serviceBreakdown?.[0];
  const sortedResources = [...resources].sort((a, b) => b.estimatedMonthlyCost - a.estimatedMonthlyCost);
  const topResource = sortedResources[0];
  const totalSavings = roundCurrency(
    optimizationFindings.filter((f) => f.status === 'open').reduce((s, f) => s + f.estimatedSavings, 0)
  );
  const stopped = resources.filter((r) => r.status === 'stopped');
  const nonCriticalRunning = resources.filter(
    (r) => r.status === 'running' && r.criticality !== 'production-critical' && r.criticality !== 'shared'
  );

  const lines = [];
  lines.push(`**[Project Scope: ${project.name} | ${project.isDemo ? 'DEMO SIMULATION DATA' : 'CONNECTED TELEMETRY'}]**`);

  if (q.includes('most money') || q.includes('expensive') || q.includes('highest') || q.includes('increasing')) {
    lines.push(
      `Actual spend is **$${financials.actualSpend}** out of **$${financials.monthlyBudget}** (${financials.percentageConsumed}%).`
    );
    if (topService) {
      lines.push(`- **Highest-spend AWS service**: \`${topService.service}\` at **$${topService.cost}**.`);
    }
    if (topResource) {
      lines.push(
        `- **Highest-cost resource**: \`${topResource.identifier}\` (${topResource.type}, ${topResource.status}) estimated at **$${topResource.estimatedMonthlyCost}/mo**.`
      );
    }
    lines.push(`- **Projected monthly total**: **$${financials.forecastMonthlySpend}** (daily avg: $${financials.dailyAverageSpend}/day).`);
  } else if (q.includes('protected') || q.includes('stopped') || q.includes('shutdown')) {
    lines.push(`Project status is **${project.status.toUpperCase()}** (Protection Mode: \`${project.protectionMode}\`, threshold: ${project.protectionThreshold}%).`);
    if (project.protectedReason) lines.push(`- **Trigger**: ${project.protectedReason}`);
    if (stopped.length > 0) {
      lines.push(`- **Stopped resources**: ${stopped.map((r) => `\`${r.identifier}\` (${r.type})`).join(', ')}.`);
    } else {
      lines.push('- No resources are currently stopped.');
    }
    if (recentActions.length > 0) {
      lines.push(`- **Latest action**: \`${recentActions[0].actionType}\` on \`${recentActions[0].resourceIdentifier}\` (${recentActions[0].executionStatus}).`);
    }
  } else if (q.includes('restart') || q.includes('restore')) {
    const restartCost = roundCurrency(stopped.reduce((s, r) => s + r.estimatedMonthlyCost, 0));
    lines.push(
      stopped.length > 0
        ? `Restarting **${stopped.length}** stopped resource(s) (${stopped.map((r) => `\`${r.identifier}\``).join(', ')}) adds an estimated **$${restartCost}/mo** run-rate.`
        : 'There are currently no stopped resources awaiting restoration.'
    );
    lines.push(
      `Applying open optimisations could save **$${totalSavings}/mo**, potentially keeping spend closer to your **$${financials.monthlyBudget}** budget. Use the **Restore Project** workflow to preview exact dependency order and approve restoration.`
    );
  } else if (q.includes('reduce') || q.includes('save') || q.includes('optim') || q.includes('instance type')) {
    lines.push(`Detected **${optimizationFindings.length}** optimisation finding(s) with **$${totalSavings}/mo** potential savings:`);
    for (const f of optimizationFindings.slice(0, 4)) {
      lines.push(`- \`${f.resourceIdentifier}\` (${f.type}): ${f.problem} — Est. savings **$${f.estimatedSavings}/mo** (Risk: ${f.riskLevel}).`);
    }
    if (nonCriticalRunning.length > 0) {
      lines.push(
        `- **Safely stoppable non-critical compute**: ${nonCriticalRunning.map((r) => `\`${r.identifier}\` ($${r.estimatedMonthlyCost}/mo)`).join(', ')}.`
      );
    }
  } else if (q.includes('projected') || q.includes('forecast') || q.includes('bill')) {
    lines.push(
      `At the current burn rate (**$${financials.dailyAverageSpend}/day**), **${project.name}** is projected to reach **$${financials.forecastMonthlySpend}** this month against a **$${financials.monthlyBudget}** budget.`
    );
    if (financials.estimatedExhaustionDate) {
      lines.push(`- **Estimated budget exhaustion date**: \`${financials.estimatedExhaustionDate}\`.`);
    }
  } else {
    lines.push(
      `Budget: **$${financials.monthlyBudget}** | Actual: **$${financials.actualSpend}** (${financials.percentageConsumed}%) | Forecast: **$${financials.forecastMonthlySpend}**.`
    );
    lines.push(
      `- Active findings: **${optimizationFindings.length}** (Est. savings **$${totalSavings}/mo**).`
    );
    if (nonCriticalRunning.length > 0) {
      lines.push(`- Eligible non-critical compute: ${nonCriticalRunning.map((r) => `\`${r.identifier}\``).join(', ')}.`);
    }
  }

  lines.push(
    '\n_Note: Generated by CloudShield Deterministic FinOps Engine (set `GEMINI_API_KEY` on the backend to enable live Google Gemini reasoning)._'
  );

  return {
    reply: lines.join('\n'),
    provider: 'deterministic-fallback',
    model: 'cloudshield-finops-v1',
  };
}

export async function chatWithProjectAssistant({ projectContext, history = [], userMessage }) {
  const ai = getGeminiClient();
  if (!ai) {
    return deterministicFallbackChat(userMessage, projectContext);
  }

  const systemInstruction = [
    `You are the dedicated CloudShield AI Financial & Infrastructure Assistant exclusively for project "${projectContext.project.name}" (ID: ${projectContext.project.id}).`,
    'STRICT RULES:',
    '1. Only use the authorized project telemetry provided in the JSON context below. Never fabricate AWS prices, metrics, or resources.',
    '2. Never claim to execute destructive AWS actions directly; direct users to CloudShield approval workflows.',
    '3. Clearly distinguish ACTUAL SPEND from FORECAST SPEND and DEMO DATA from CONNECTED AWS DATA.',
    '4. Never access or speculate about any other project unless explicitly listed in dependencies.',
    '5. Keep financial numbers exact to the deterministic telemetry provided.',
    '',
    'AUTHORIZED PROJECT CONTEXT:',
    JSON.stringify(projectContext, null, 2),
  ].join('\n');

  const conversationContents = [
    ...history.slice(-10).map((m) => ({
      role: m.sender === 'user' ? 'user' : 'model',
      parts: [{ text: m.message }],
    })),
    { role: 'user', parts: [{ text: userMessage }] },
  ];

  try {
    const response = await ai.models.generateContent({
      model: config.geminiModel,
      contents: conversationContents,
      config: {
        systemInstruction,
        temperature: 0.3,
      },
    });
    const text = response?.text || '';
    if (!text.trim()) {
      return deterministicFallbackChat(userMessage, projectContext);
    }
    return {
      reply: text,
      provider: 'google-gemini',
      model: config.geminiModel,
    };
  } catch (err) {
    const fallback = deterministicFallbackChat(userMessage, projectContext);
    return {
      ...fallback,
      reply: `${fallback.reply}\n\n_(Live Gemini API fallback triggered: ${err.message})_`,
    };
  }
}

export async function enrichOptimisationWithGemini({ projectContext, deterministicFindings = [] }) {
  const ai = getGeminiClient();
  if (!ai || deterministicFindings.length === 0) {
    return {
      provider: ai ? 'google-gemini' : 'deterministic-fallback',
      executiveSummary:
        deterministicFindings.length > 0
          ? `Identified ${deterministicFindings.length} deterministic optimisation opportunities for ${projectContext.project.name} totalling $${roundCurrency(
              deterministicFindings.reduce((s, f) => s + Number(f.estimatedSavings || 0), 0)
            )}/mo in potential savings.`
          : `No wasteful or unattributed resources detected for ${projectContext.project.name} based on current evidence.`,
      findings: deterministicFindings,
    };
  }

  try {
    const prompt = [
      `Analyse these deterministic FinOps findings for project "${projectContext.project.name}" (budget $${projectContext.financials.monthlyBudget}, actual $${projectContext.financials.actualSpend}).`,
      'Do NOT invent new prices or alter estimatedSavings numbers. Provide a concise executive summary (2-3 sentences) explaining the top impact and safest execution order.',
      JSON.stringify(deterministicFindings, null, 2),
    ].join('\n\n');

    const response = await ai.models.generateContent({
      model: config.geminiModel,
      contents: prompt,
      config: { temperature: 0.2 },
    });

    return {
      provider: 'google-gemini',
      executiveSummary: response?.text || 'Gemini analysis complete.',
      findings: deterministicFindings,
    };
  } catch {
    return {
      provider: 'deterministic-fallback',
      executiveSummary: `Identified ${deterministicFindings.length} deterministic optimisation opportunities for ${projectContext.project.name}.`,
      findings: deterministicFindings,
    };
  }
}

export async function generateProtectionInvestigationSummary({ projectContext, reason, eligibleResources, protectedResources }) {
  const ai = getGeminiClient();
  const baseSummary = `Protection threshold triggered for ${projectContext.project.name}: ${reason}. Eligible non-critical compute (${eligibleResources.length}): ${
    eligibleResources.map((r) => r.resource_identifier).join(', ') || 'None'
  }. Protected critical/database resources (${protectedResources.length}): ${
    protectedResources.map((r) => r.resource_identifier).join(', ') || 'None'
  }.`;

  if (!ai) {
    return { provider: 'deterministic-fallback', summary: baseSummary };
  }

  try {
    const response = await ai.models.generateContent({
      model: config.geminiModel,
      contents: `Summarize this budget protection investigation clearly in 3 concise bullet points for an infrastructure operator. Do not invent metrics.\n\nContext:\n${baseSummary}\nActual Spend: $${projectContext.financials.actualSpend} / Budget: $${projectContext.financials.monthlyBudget}`,
      config: { temperature: 0.2 },
    });
    return {
      provider: 'google-gemini',
      summary: response?.text || baseSummary,
    };
  } catch {
    return { provider: 'deterministic-fallback', summary: baseSummary };
  }
}

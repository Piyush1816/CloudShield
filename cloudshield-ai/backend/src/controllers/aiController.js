import crypto from 'crypto';
import { query } from '../config/db.js';
import { AppError, asyncHandler } from '../utils/errors.js';
import { aggregateCostRecords, evaluateBudgetStatus } from '../services/billing/budgetEngine.js';
import { calculateProjectForecast } from '../services/forecasting/forecastService.js';
import { detectForgottenResources } from '../services/optimisation/forgottenResourceDetector.js';
import {
  buildProjectAiContext,
  chatWithProjectAssistant,
  enrichOptimisationWithGemini,
} from '../services/gemini/geminiService.js';

async function gatherAuthorizedProjectContext(projectId, userId) {
  const projRes = await query('SELECT * FROM projects WHERE id = $1 AND user_id = $2', [projectId, userId]);
  if (projRes.rows.length === 0) throw new AppError('Project not found or access denied.', 404, 'PROJECT_NOT_FOUND');
  const project = projRes.rows[0];

  const [costRes, resRes, findRes, actionRes, histRes] = await Promise.all([
    query('SELECT * FROM cost_records WHERE project_id = $1 ORDER BY usage_date ASC', [projectId]),
    query('SELECT * FROM project_resources WHERE project_id = $1', [projectId]),
    query('SELECT * FROM optimization_findings WHERE project_id = $1 ORDER BY created_at DESC', [projectId]),
    query('SELECT * FROM resource_actions WHERE project_id = $1 ORDER BY created_at DESC LIMIT 15', [projectId]),
    query('SELECT * FROM budget_history WHERE project_id = $1 ORDER BY created_at DESC LIMIT 10', [projectId]),
  ]);

  const agg = aggregateCostRecords(costRes.rows, project.currency);
  const budgetEvaluation = evaluateBudgetStatus({
    monthlyBudget: Number(project.monthly_budget),
    actualSpend: agg.totalCombinedSpend,
    currency: project.currency,
    protectionThreshold: Number(project.protection_threshold),
    warningThresholds: project.warning_thresholds,
    isProtectedMode: project.status === 'protected',
  });
  const forecast = calculateProjectForecast({
    monthlyBudget: Number(project.monthly_budget),
    actualSpend: agg.totalCombinedSpend,
    dailyHistory: agg.dailyHistory,
  });

  const projectContext = buildProjectAiContext({
    project,
    budgetEvaluation,
    forecast,
    resources: resRes.rows,
    findings: findRes.rows,
    actions: actionRes.rows,
    budgetHistory: histRes.rows,
    serviceBreakdown: agg.serviceBreakdown,
  });

  return { project, resources: resRes.rows, projectContext };
}

export const chatWithProject = asyncHandler(async (req, res) => {
  const { id: projectId } = req.params;
  const { message, conversationId } = req.body;

  const { project, projectContext } = await gatherAuthorizedProjectContext(projectId, req.user.id);

  let activeConvId = conversationId;
  if (activeConvId) {
    // Enforce strict project & user scoping on conversation
    const convCheck = await query('SELECT * FROM ai_conversations WHERE id = $1 AND project_id = $2 AND user_id = $3', [
      activeConvId,
      projectId,
      req.user.id,
    ]);
    if (convCheck.rows.length === 0) {
      throw new AppError('Conversation does not belong to this project.', 403, 'CROSS_PROJECT_ACCESS_DENIED');
    }
  } else {
    const existingConv = await query(
      'SELECT * FROM ai_conversations WHERE project_id = $1 AND user_id = $2 ORDER BY created_at DESC LIMIT 1',
      [projectId, req.user.id]
    );
    if (existingConv.rows.length > 0) {
      activeConvId = existingConv.rows[0].id;
    } else {
      activeConvId = crypto.randomUUID();
      await query(
        `INSERT INTO ai_conversations (id, project_id, user_id, title) VALUES ($1, $2, $3, $4)`,
        [activeConvId, projectId, req.user.id, `${project.name} AI Assistant`]
      );
    }
  }

  const historyRes = await query('SELECT * FROM ai_messages WHERE conversation_id = $1 ORDER BY created_at ASC', [activeConvId]);

  await query(
    `INSERT INTO ai_messages (id, conversation_id, sender, message) VALUES ($1, $2, 'user', $3)`,
    [crypto.randomUUID(), activeConvId, message]
  );

  const aiResult = await chatWithProjectAssistant({
    projectContext,
    history: historyRes.rows,
    userMessage: message,
  });

  const assistantMsgId = crypto.randomUUID();
  await query(
    `INSERT INTO ai_messages (id, conversation_id, sender, message, metadata) VALUES ($1, $2, 'assistant', $3, $4::jsonb)`,
    [assistantMsgId, activeConvId, aiResult.reply, JSON.stringify({ provider: aiResult.provider, model: aiResult.model })]
  );

  res.json({
    success: true,
    data: {
      conversationId: activeConvId,
      reply: aiResult.reply,
      provider: aiResult.provider,
      model: aiResult.model,
    },
  });
});

export const listConversations = asyncHandler(async (req, res) => {
  const { id: projectId } = req.params;
  const projCheck = await query('SELECT id FROM projects WHERE id = $1 AND user_id = $2', [projectId, req.user.id]);
  if (projCheck.rows.length === 0) throw new AppError('Project not found.', 404, 'PROJECT_NOT_FOUND');

  const convs = await query(
    'SELECT * FROM ai_conversations WHERE project_id = $1 AND user_id = $2 ORDER BY created_at DESC',
    [projectId, req.user.id]
  );
  const conversations = await Promise.all(
    convs.rows.map(async (c) => {
      const msgs = await query('SELECT * FROM ai_messages WHERE conversation_id = $1 ORDER BY created_at ASC', [c.id]);
      return { ...c, messages: msgs.rows };
    })
  );

  res.json({ success: true, data: { conversations } });
});

export const runOptimisation = asyncHandler(async (req, res) => {
  const { id: projectId } = req.params;
  const { project, resources, projectContext } = await gatherAuthorizedProjectContext(projectId, req.user.id);

  const deterministicFindings = detectForgottenResources({ project, resources });
  const enriched = await enrichOptimisationWithGemini({ projectContext, deterministicFindings });

  // Persist newly detected findings if not already open for same resource + type
  const persisted = [];
  for (const f of enriched.findings) {
    const existing = await query(
      `SELECT * FROM optimization_findings WHERE project_id = $1 AND resource_identifier = $2 AND finding_type = $3 AND status = 'open'`,
      [projectId, f.resourceIdentifier, f.findingType]
    );
    if (existing.rows.length > 0) {
      persisted.push(existing.rows[0]);
    } else {
      const inserted = await query(
        `INSERT INTO optimization_findings
         (id, project_id, resource_identifier, finding_type, problem_summary, evidence, recommendation, implementation_steps, potential_risks, estimated_savings, risk_level, requires_approval, ai_generated, status)
         VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7, $8::jsonb, $9, $10, $11, $12, $13, 'open')
         RETURNING *`,
        [
          crypto.randomUUID(),
          projectId,
          f.resourceIdentifier,
          f.findingType,
          f.problemSummary,
          JSON.stringify(f.evidence || {}),
          f.recommendation,
          JSON.stringify(f.implementationSteps || []),
          f.potentialRisks,
          f.estimatedSavings,
          f.riskLevel,
          Boolean(f.requiresApproval),
          enriched.provider === 'google-gemini',
        ]
      );
      persisted.push(inserted.rows[0]);
    }
  }

  await query(
    `INSERT INTO audit_logs (id, user_id, project_id, action, details, is_demo)
     VALUES ($1, $2, $3, 'AI_OPTIMISATION_RUN', $4, $5)`,
    [crypto.randomUUID(), req.user.id, projectId, JSON.stringify({ provider: enriched.provider, findingsCount: persisted.length }), project.is_demo]
  );

  res.json({
    success: true,
    data: {
      provider: enriched.provider,
      executiveSummary: enriched.executiveSummary,
      findings: persisted,
    },
  });
});

export const updateFindingStatus = asyncHandler(async (req, res) => {
  const { id: projectId, findingId } = req.params;
  const { status } = req.body;
  if (!['approved', 'dismissed', 'applied', 'open'].includes(status)) {
    throw new AppError('Invalid finding status.', 400, 'INVALID_STATUS');
  }

  const projCheck = await query('SELECT id, is_demo FROM projects WHERE id = $1 AND user_id = $2', [projectId, req.user.id]);
  if (projCheck.rows.length === 0) throw new AppError('Project not found.', 404, 'PROJECT_NOT_FOUND');

  const upd = await query(
    `UPDATE optimization_findings SET status = $1 WHERE id = $2 AND project_id = $3 RETURNING *`,
    [status, findingId, projectId]
  );
  if (upd.rows.length === 0) throw new AppError('Optimization finding not found.', 404, 'FINDING_NOT_FOUND');

  await query(
    `INSERT INTO audit_logs (id, user_id, project_id, action, details, is_demo)
     VALUES ($1, $2, $3, 'OPTIMISATION_FINDING_UPDATED', $4, $5)`,
    [crypto.randomUUID(), req.user.id, projectId, JSON.stringify({ findingId, status }), projCheck.rows[0].is_demo]
  );

  res.json({ success: true, data: { finding: upd.rows[0] } });
});

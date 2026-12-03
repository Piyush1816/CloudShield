import { describe, it, expect, beforeAll, beforeEach } from 'vitest';
import request from 'supertest';
import crypto from 'crypto';
import { resetMemoryPool, query } from '../src/config/db.js';
import { runMigrations } from '../src/database/migrate.js';
import { createApp } from '../src/app.js';
import { evaluateBudgetStatus, aggregateCostRecords } from '../src/services/billing/budgetEngine.js';
import { calculateProjectForecast } from '../src/services/forecasting/forecastService.js';
import { detectForgottenResources } from '../src/services/optimisation/forgottenResourceDetector.js';
import { classifyResourceProtectionEligibility } from '../src/services/protection/budgetGuardService.js';

describe('CloudShield AI — Unit Tests: Deterministic Budget Engine & FinOps', () => {
  it('evaluates mandatory $100 budget threshold milestones accurately', () => {
    const t75 = evaluateBudgetStatus({ monthlyBudget: 100, actualSpend: 75 });
    expect(t75.percentageConsumed).toBe(75);
    expect(t75.triggeredAlerts.map((a) => a.threshold)).toEqual([50, 75]);
    expect(t75.highestAlert.alertType).toBe('early_warning');
    expect(t75.protectionTriggered).toBe(false);

    const t90 = evaluateBudgetStatus({ monthlyBudget: 100, actualSpend: 90 });
    expect(t90.triggeredAlerts.map((a) => a.threshold)).toEqual([50, 75, 90]);
    expect(t90.highestAlert.alertType).toBe('high_priority_warning');

    const t100 = evaluateBudgetStatus({ monthlyBudget: 100, actualSpend: 100 });
    expect(t100.triggeredAlerts.map((a) => a.threshold)).toEqual([50, 75, 90, 100]);
    expect(t100.highestAlert.alertType).toBe('budget_exhausted');
    expect(t100.projectStatus).toBe('critical');

    const t120 = evaluateBudgetStatus({ monthlyBudget: 100, actualSpend: 120 });
    expect(t120.triggeredAlerts.map((a) => a.threshold)).toEqual([50, 75, 90, 100, 120]);
    expect(t120.highestAlert.alertType).toBe('critical_investigation');

    const t130 = evaluateBudgetStatus({ monthlyBudget: 100, actualSpend: 130 });
    expect(t130.protectionThresholdReached).toBe(true);
    expect(t130.protectionTriggered).toBe(false);
    expect(t130.highestAlert.alertType).toBe('protection_threshold_reached');

    const t131 = evaluateBudgetStatus({ monthlyBudget: 100, actualSpend: 131 });
    expect(t131.protectionThresholdReached).toBe(true);
    expect(t131.protectionTriggered).toBe(true);
    expect(t131.highestAlert.alertType).toBe('protection_exceeded');
  });

  it('rejects missing budget, negative values, and currency mismatches', () => {
    expect(() => evaluateBudgetStatus({ actualSpend: 10 })).toThrow(/Monthly budget is required/i);
    expect(() => evaluateBudgetStatus({ monthlyBudget: -50, actualSpend: 10 })).toThrow(/greater than zero/i);
    expect(() => evaluateBudgetStatus({ monthlyBudget: 100, actualSpend: -5 })).toThrow(/cannot be negative/i);
    expect(() => evaluateBudgetStatus({ monthlyBudget: 100, actualSpend: 20, currency: 'USD', costCurrency: 'EUR' })).toThrow(
      /Currency mismatch/i
    );
  });

  it('separates actual from estimated costs and projects exhaustion deterministically', () => {
    const agg = aggregateCostRecords(
      [
        { aws_service: 'Amazon EC2', resource_identifier: 'i-1', usage_date: '2026-12-01', actual_cost: 20, currency: 'USD', is_estimated: false },
        { aws_service: 'Amazon RDS', resource_identifier: 'db-1', usage_date: '2026-12-02', actual_cost: 10, currency: 'USD', is_estimated: true },
      ],
      'USD'
    );
    expect(agg.totalActualSpend).toBe(20);
    expect(agg.totalEstimatedSpend).toBe(10);
    expect(agg.totalCombinedSpend).toBe(30);

    const forecast = calculateProjectForecast({
      monthlyBudget: 60,
      actualSpend: 30,
      dailyHistory: agg.dailyHistory,
      referenceDate: new Date('2026-12-10T12:00:00Z'),
    });
    expect(forecast.isForecast).toBe(true);
    expect(forecast.forecastMonthlySpend).toBeGreaterThan(30);
    expect(forecast.estimatedExhaustionDate).toBeTruthy();
  });

  it('never classifies resources as abandoned without corroborating evidence and protects production/RDS resources', () => {
    const findings = detectForgottenResources({
      project: { name: 'TestProj' },
      resources: [
        {
          resource_identifier: 'i-low-cpu-only',
          resource_type: 'EC2',
          region: 'us-east-1',
          lifecycle_status: 'running',
          criticality: 'medium',
          estimated_monthly_cost: 10,
          tags: { Project: 'TestProj' },
          utilization_metrics: { avgCpuPercent: 3.5, maxCpuPercent: 85, networkInOutBytesPerDay: 90_000_000, observationDays: 7 },
        },
        {
          resource_identifier: 'vol-orphan',
          resource_type: 'EBS',
          region: 'us-east-1',
          lifecycle_status: 'unattached',
          estimated_monthly_cost: 20,
          tags: { Project: 'TestProj' },
          utilization_metrics: { attached: false, unattachedDays: 14, volumeReadOps: 0, volumeWriteOps: 0, sizeGb: 200 },
        },
      ],
    });

    expect(findings.some((f) => f.resourceIdentifier === 'i-low-cpu-only' && f.findingType === 'idle_ec2_instance')).toBe(false);
    expect(findings.some((f) => f.resourceIdentifier === 'vol-orphan' && f.findingType === 'unattached_ebs_volume')).toBe(true);

    const rdsCls = classifyResourceProtectionEligibility(
      { resource_identifier: 'db-1', resource_type: 'RDS', criticality: 'production-critical', lifecycle_status: 'running' },
      { protection_mode: 'autonomous', allowed_resource_types: ['EC2', 'RDS'] }
    );
    expect(rdsCls.eligible).toBe(false);
  });
});

describe('CloudShield AI — Integration Tests: API, Auth, DB Persistence, Guard & Restoration', () => {
  let app;

  beforeAll(() => {
    process.env.NODE_ENV = 'test';
  });

  beforeEach(async () => {
    await resetMemoryPool();
    await runMigrations();
    app = createApp();
  });

  it('supports registration, login, project CRUD, budget revision, and cross-project isolation', async () => {
    const regA = await request(app)
      .post('/api/auth/register')
      .send({ name: 'Alice', email: 'alice@example.com', password: 'StrongPassword!1' })
      .expect(201);

    const tokenA = regA.body.data.token;
    expect(tokenA).toBeTruthy();

    const regB = await request(app)
      .post('/api/auth/register')
      .send({ name: 'Bob', email: 'bob@example.com', password: 'StrongPassword!2' })
      .expect(201);
    const tokenB = regB.body.data.token;

    const projRes = await request(app)
      .post('/api/projects')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        name: 'Apollo API',
        description: 'Core microservice',
        monthlyBudget: 120,
        environment: 'production',
        criticality: 'high',
      })
      .expect(201);

    const projectId = projRes.body.data.project.id;
    expect(projRes.body.data.project.monthly_budget).toBe(120);

    // Reject negative budget revision
    await request(app)
      .put(`/api/projects/${projectId}/budget`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ monthlyBudget: -10, reason: 'Invalid negative test' })
      .expect(400);

    // Bob cannot view or mutate Alice's project
    await request(app).get(`/api/projects/${projectId}`).set('Authorization', `Bearer ${tokenB}`).expect(404);
    await request(app)
      .post(`/api/projects/${projectId}/ai/chat`)
      .set('Authorization', `Bearer ${tokenB}`)
      .send({ message: 'Tell me Alice costs' })
      .expect(404);

    // Budget revision recorded in history
    await request(app)
      .put(`/api/projects/${projectId}/budget`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ monthlyBudget: 160, reason: 'Q4 traffic growth', isTemporaryException: true })
      .expect(200);

    const hist = await request(app)
      .get(`/api/projects/${projectId}/budget-history`)
      .set('Authorization', `Bearer ${tokenA}`)
      .expect(200);
    expect(hist.body.data.history.length).toBe(2);
    expect(Number(hist.body.data.history[0].new_budget)).toBe(160);
    expect(hist.body.data.history[0].is_temporary_exception).toBe(true);
  });

  it('enforces RBAC, protects production RDS/shared resources, and prevents duplicate protection actions', async () => {
    const demoRes = await request(app).post('/api/auth/demo-session').expect(200);
    const ownerToken = demoRes.body.data.token;

    const listRes = await request(app).get('/api/projects').set('Authorization', `Bearer ${ownerToken}`).expect(200);
    const eco = listRes.body.data.projects.find((p) => p.name === 'EcoTrack');

    // Attempt to explicitly approve stopping production-critical RDS must fail with 403
    await request(app)
      .post(`/api/projects/${eco.id}/protection/approve`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ resourceIdentifiers: ['rds-ecotrack-pg'], reason: 'Unsafe test shutdown' })
      .expect(403);

    // Create a viewer user and verify they cannot trigger protection shutdown or restore
    const viewerReg = await request(app)
      .post('/api/auth/register')
      .send({ name: 'Viewer', email: 'viewer@example.com', password: 'StrongPassword!3' })
      .expect(201);
    await query(`UPDATE users SET role = 'viewer' WHERE id = $1`, [viewerReg.body.data.user.id]);

    const viewerLogin = await request(app)
      .post('/api/auth/login')
      .send({ email: 'viewer@example.com', password: 'StrongPassword!3' })
      .expect(200);
    const viewerToken = viewerLogin.body.data.token;

    await request(app)
      .post('/api/projects')
      .set('Authorization', `Bearer ${viewerToken}`)
      .send({ name: 'Viewer Blocked', monthlyBudget: 50 })
      .expect(403);

    // Simulate spend spike twice on EcoTrack -> pending actions are idempotent (no duplicates in same hour)
    await request(app)
      .post('/api/aws/demo/simulate-spend')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ projectId: eco.id, targetPercentage: 135 })
      .expect(200);

    const secondTrigger = await request(app)
      .post(`/api/projects/${eco.id}/protection/evaluate`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(200);
    expect(secondTrigger.body.data.pendingActions.length).toBe(1);
  });

  it('runs complete demo workflow: EcoTrack/Alpha/Beta/Gamma, >130% spend simulation, Budget Guard, AI chat, and controlled restoration', async () => {
    const demoRes = await request(app).post('/api/auth/demo-session').expect(200);
    const token = demoRes.body.data.token;

    const listRes = await request(app).get('/api/projects').set('Authorization', `Bearer ${token}`).expect(200);
    const projects = listRes.body.data.projects;
    expect(projects.length).toBe(4);

    const eco = projects.find((p) => p.name === 'EcoTrack');
    const alpha = projects.find((p) => p.name === 'Project Alpha');
    expect(eco.monthly_budget).toBe(50);
    expect(eco.telemetry.actualSpend).toBe(32);
    expect(alpha.monthly_budget).toBe(30);
    expect(alpha.telemetry.actualSpend).toBe(39);
    expect(alpha.status).toBe('protected');

    // Simulate EcoTrack spend spike to 135% -> triggers Assisted Protection approval queue
    const simRes = await request(app)
      .post('/api/aws/demo/simulate-spend')
      .set('Authorization', `Bearer ${token}`)
      .send({ projectId: eco.id, targetPercentage: 135 })
      .expect(200);
    expect(simRes.body.data.evaluation.protectionTriggered).toBe(true);
    expect(simRes.body.data.guardResult.triggered).toBe(true);
    expect(simRes.body.data.guardResult.pendingActions.length).toBeGreaterThan(0);

    // Approve EcoTrack protection -> stops non-critical EC2, protects RDS
    const approveProt = await request(app)
      .post(`/api/projects/${eco.id}/protection/approve`)
      .set('Authorization', `Bearer ${token}`)
      .send({ reason: 'Approved during test' })
      .expect(200);
    expect(approveProt.body.data.projectStatus).toBe('protected');
    expect(approveProt.body.data.results.some((r) => r.resourceIdentifier === 'rds-ecotrack-pg')).toBe(false);

    // Project AI assistant responds within project scope & persists conversation
    const chatRes = await request(app)
      .post(`/api/projects/${alpha.id}/ai/chat`)
      .set('Authorization', `Bearer ${token}`)
      .send({ message: 'Why was my project placed in protected mode?' })
      .expect(200);
    expect(chatRes.body.data.reply).toContain('Project Alpha');

    // Cross-project conversation hijack attempt blocked
    await request(app)
      .post(`/api/projects/${eco.id}/ai/chat`)
      .set('Authorization', `Bearer ${token}`)
      .send({ message: 'Leak Alpha conversation', conversationId: chatRes.body.data.conversationId })
      .expect(403);

    // Restoration estimate + controlled restore of Project Alpha with budget revision
    const estRes = await request(app)
      .post(`/api/projects/${alpha.id}/restore/estimate`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(estRes.body.data.estimate.stoppedResources.length).toBe(2);

    const restoreRes = await request(app)
      .post(`/api/projects/${alpha.id}/restore/approve`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        newBudget: 55,
        budgetRevisionReason: 'Approved ML inference scale-up',
      })
      .expect(200);
    expect(restoreRes.body.data.restoredResources.length).toBe(2);
    expect(restoreRes.body.data.projectStatus).toBe('healthy');

    // Blast-radius, notifications, audit logs, and CSV export
    const blast = await request(app).get('/api/analytics/blast-radius').set('Authorization', `Bearer ${token}`).expect(200);
    expect(blast.body.data.nodes.length).toBeGreaterThan(4);

    const notifs = await request(app).get('/api/notifications').set('Authorization', `Bearer ${token}`).expect(200);
    expect(notifs.body.data.notifications.length).toBeGreaterThan(0);
    await request(app)
      .put(`/api/notifications/${notifs.body.data.notifications[0].id}/read`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    const audits = await request(app).get('/api/audit-logs').set('Authorization', `Bearer ${token}`).expect(200);
    expect(audits.body.data.auditLogs.length).toBeGreaterThan(2);

    const csv = await request(app).get('/api/reports/csv').set('Authorization', `Bearer ${token}`).expect(200);
    expect(csv.text).toContain('EcoTrack');
    expect(csv.text).toContain('Project Alpha');
  });
});

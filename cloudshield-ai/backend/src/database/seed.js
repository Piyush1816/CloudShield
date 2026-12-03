import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import { pathToFileURL } from 'url';
import { query, withTransaction } from '../config/db.js';
import { runMigrations } from './migrate.js';

export const DEMO_EMAIL = 'demo@cloudshield.ai';
export const DEMO_PASSWORD = 'DemoShield!2026';

export async function seedDemoUser(clientOrQuery, { userId, name = 'CloudShield Demo Commander', email = DEMO_EMAIL, passwordHash }) {
  const exec = (sql, params) => (clientOrQuery ? clientOrQuery.query(sql, params) : query(sql, params));
  const awsConnId = crypto.randomUUID();

  await exec(
    `INSERT INTO aws_connections (id, user_id, account_identifier, account_alias, role_arn, external_id_reference, region, connection_status, permissions_scope, is_demo, last_sync_at, sync_history)
     VALUES ($1, $2, '123456789012', 'AWS Demo Sandbox (Simulated)', 'arn:aws:iam::123456789012:role/CloudShieldDemoRole', 'cloudshield-demo-ext-01', 'us-east-1', 'demo', 'read_and_protect', TRUE, NOW(), $3)`,
    [
      awsConnId,
      userId,
      JSON.stringify([
        { syncedAt: new Date().toISOString(), status: 'demo_synced', resourcesDiscovered: 11, source: 'DEMO_SIMULATION' },
      ]),
    ]
  );

  const now = new Date();
  const year = now.getUTCFullYear();
  const month = now.getUTCMonth();
  const todayDay = Math.max(5, now.getUTCDate());

  const dateStr = (dayOffset) => {
    const d = Math.max(1, Math.min(todayDay, dayOffset));
    return new Date(Date.UTC(year, month, d)).toISOString().slice(0, 10);
  };

  // 1. EcoTrack ($50 budget, $32 actual)
  const ecoId = crypto.randomUUID();
  await exec(
    `INSERT INTO projects (id, user_id, aws_connection_id, name, description, monthly_budget, currency, environment, criticality, protection_mode, protection_threshold, tags, status, is_demo)
     VALUES ($1, $2, $3, 'EcoTrack', 'Carbon telemetry & IoT ingestion API cluster (Demo)', 50.00, 'USD', 'production', 'high', 'assisted', 130.00, '{"Project":"EcoTrack","CostCenter":"Sustainability"}'::jsonb, 'healthy', TRUE)`,
    [ecoId, userId, awsConnId]
  );

  // 2. Project Alpha ($30 budget, $39 actual, Protected Mode)
  const alphaId = crypto.randomUUID();
  await exec(
    `INSERT INTO projects (id, user_id, aws_connection_id, name, description, monthly_budget, currency, environment, criticality, protection_mode, protection_threshold, tags, status, is_demo, protected_at, protected_reason)
     VALUES ($1, $2, $3, 'Project Alpha', 'ML batch inference & staging microservices (Demo)', 30.00, 'USD', 'staging', 'medium', 'autonomous', 130.00, $4::jsonb, 'protected', TRUE, NOW(), $5)`,
    [
      alphaId,
      userId,
      awsConnId,
      JSON.stringify({ Project: 'ProjectAlpha', Owner: 'ML-Ops' }),
      'DEMO SIMULATION: Actual spending ($39.00) reached 130% of $30.00 budget following runaway batch compute spike.',
    ]
  );

  // 3. Project Beta ($100 budget, $41 actual)
  const betaId = crypto.randomUUID();
  await exec(
    `INSERT INTO projects (id, user_id, aws_connection_id, name, description, monthly_budget, currency, environment, criticality, protection_mode, protection_threshold, tags, status, is_demo)
     VALUES ($1, $2, $3, 'Project Beta', 'Customer analytics & shared edge gateway (Demo)', 100.00, 'USD', 'production', 'mission-critical', 'assisted', 130.00, '{"Project":"ProjectBeta","Tier":"Core"}'::jsonb, 'healthy', TRUE)`,
    [betaId, userId, awsConnId]
  );

  // 4. Project Gamma ($25 budget, $8 actual)
  const gammaId = crypto.randomUUID();
  await exec(
    `INSERT INTO projects (id, user_id, aws_connection_id, name, description, monthly_budget, currency, environment, criticality, protection_mode, protection_threshold, tags, status, is_demo)
     VALUES ($1, $2, $3, 'Project Gamma', 'Developer preview sandbox & webhook relay (Demo)', 25.00, 'USD', 'development', 'low', 'monitor', 130.00, '{"Project":"ProjectGamma","Team":"Platform"}'::jsonb, 'healthy', TRUE)`,
    [gammaId, userId, awsConnId]
  );

  // Protection Policies for all 4
  const policies = [
    [ecoId, 'assisted', 130, '["EC2","ECS"]', '[]', '["rds-ecotrack-pg"]', false],
    [alphaId, 'autonomous', 130, '["EC2","ECS"]', '["i-0alpha771c","i-0alpha772d"]', '["rds-alpha-core"]', true],
    [betaId, 'assisted', 130, '["EC2"]', '[]', '["alb-beta-edge"]', false],
    [gammaId, 'monitor', 130, '["EC2"]', '[]', '[]', false],
  ];
  for (const [pid, mode, thresh, types, allowlist, prot, auto] of policies) {
    await exec(
      `INSERT INTO protection_policies (id, project_id, protection_mode, threshold_percentage, allowed_resource_types, allowlisted_resources, protected_resources, auto_action_enabled)
       VALUES ($1, $2, $3, $4, $5::jsonb, $6::jsonb, $7::jsonb, $8)`,
      [crypto.randomUUID(), pid, mode, thresh, types, allowlist, prot, auto]
    );
  }

  // Resources
  const resources = [
    // EcoTrack
    [ecoId, 'i-0eco8812a', 'ecotrack-api-01', 'EC2', 'us-east-1', { Project: 'EcoTrack', Environment: 'production' }, 'high', 'running', 18.5, { instanceType: 't3.small', avgCpuPercent: 42.3, maxCpuPercent: 68.1, observationDays: 14 }, [{ target: 'rds-ecotrack-pg', verified: true }, { target: 'alb-beta-edge', verified: false }]],
    [ecoId, 'rds-ecotrack-pg', 'ecotrack-postgres', 'RDS', 'us-east-1', { Project: 'EcoTrack', Environment: 'production' }, 'production-critical', 'running', 16.0, { engine: 'postgres', avgCpuPercent: 28.0 }, []],
    [ecoId, 'vol-0eco991b', 'ecotrack-orphan-vol', 'EBS', 'us-east-1', { Environment: 'production' }, 'low', 'unattached', 8.0, { attached: false, sizeGb: 80, unattachedDays: 21, volumeReadOps: 0, volumeWriteOps: 0 }, []],

    // Project Alpha (Protected Mode — 2 stopped EC2, 1 protected RDS)
    [alphaId, 'i-0alpha771c', 'alpha-batch-worker', 'EC2', 'us-east-1', { Project: 'ProjectAlpha', CloudShieldEligible: 'true' }, 'low', 'stopped', 14.0, { instanceType: 't3.medium', avgCpuPercent: 2.1, maxCpuPercent: 6.4, networkInOutBytesPerDay: 850000, observationDays: 10 }, [{ target: 'rds-alpha-core', verified: true }]],
    [alphaId, 'i-0alpha772d', 'alpha-staging-api', 'EC2', 'us-east-1', { Project: 'ProjectAlpha', CloudShieldEligible: 'true' }, 'medium', 'stopped', 9.5, { instanceType: 't3.small', avgCpuPercent: 18.4, observationDays: 10 }, [{ target: 'rds-alpha-core', verified: true }]],
    [alphaId, 'rds-alpha-core', 'alpha-core-db', 'RDS', 'us-east-1', { Project: 'ProjectAlpha' }, 'production-critical', 'running', 15.5, { engine: 'postgres', avgCpuPercent: 19.2 }, []],

    // Project Beta
    [betaId, 'i-0beta4410e', 'beta-analytics-node', 'EC2', 'us-east-1', { Project: 'ProjectBeta' }, 'medium', 'running', 28.0, { instanceType: 'c6i.large', avgCpuPercent: 4.2, maxCpuPercent: 9.8, networkInOutBytesPerDay: 1200000, observationDays: 12 }, [{ target: 'alb-beta-edge', verified: true }]],
    [betaId, 'alb-beta-edge', 'shared-edge-alb', 'ELB', 'us-east-1', { Project: 'ProjectBeta', Shared: 'true' }, 'shared', 'running', 18.0, { requestCount7d: 482000, bytesProcessed7d: 94000000, healthyTargetCount: 3 }, []],

    // Project Gamma
    [gammaId, 'i-0gamma109f', 'gamma-dev-sandbox', 'EC2', 'us-east-1', { Project: 'ProjectGamma' }, 'low', 'running', 6.5, { instanceType: 't3.micro', avgCpuPercent: 14.5, observationDays: 7 }, []],
    [gammaId, 'nat-gamma-01', 'gamma-nat-gw', 'NAT_GATEWAY', 'us-east-1', {}, 'low', 'running', 12.0, { activeConnections7d: 0, bytesProcessed7d: 2048 }, []],
  ];

  for (const [pid, rId, rName, rType, reg, tags, crit, lStatus, estCost, metrics, deps] of resources) {
    await exec(
      `INSERT INTO project_resources (id, project_id, aws_connection_id, resource_identifier, resource_name, resource_type, region, tags, criticality, lifecycle_status, estimated_monthly_cost, utilization_metrics, dependencies, is_demo)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9, $10, $11, $12::jsonb, $13::jsonb, TRUE)`,
      [crypto.randomUUID(), pid, awsConnId, rId, rName, rType, reg, JSON.stringify(tags), crit, lStatus, estCost, JSON.stringify(metrics), JSON.stringify(deps)]
    );
  }

  // Cost records summing deterministically to exact target demo totals:
  // EcoTrack = $32.00, Project Alpha = $39.00, Project Beta = $41.00, Project Gamma = $8.00
  const costRows = [
    // EcoTrack ($32.00)
    [ecoId, 'i-0eco8812a', 'Amazon EC2', dateStr(1), 6.0],
    [ecoId, 'i-0eco8812a', 'Amazon EC2', dateStr(Math.max(2, Math.floor(todayDay / 2))), 6.0],
    [ecoId, 'rds-ecotrack-pg', 'Amazon RDS', dateStr(Math.max(2, Math.floor(todayDay / 2))), 12.0],
    [ecoId, 'vol-0eco991b', 'Amazon EBS', dateStr(todayDay), 8.0],

    // Project Alpha ($39.00)
    [alphaId, 'i-0alpha771c', 'Amazon EC2', dateStr(1), 8.0],
    [alphaId, 'i-0alpha771c', 'Amazon EC2', dateStr(Math.max(2, Math.floor(todayDay / 2))), 11.5],
    [alphaId, 'i-0alpha772d', 'Amazon EC2', dateStr(Math.max(2, Math.floor(todayDay / 2))), 8.0],
    [alphaId, 'rds-alpha-core', 'Amazon RDS', dateStr(todayDay), 11.5],

    // Project Beta ($41.00)
    [betaId, 'i-0beta4410e', 'Amazon EC2', dateStr(1), 13.0],
    [betaId, 'i-0beta4410e', 'Amazon EC2', dateStr(Math.max(2, Math.floor(todayDay / 2))), 14.0],
    [betaId, 'alb-beta-edge', 'Elastic Load Balancing', dateStr(todayDay), 14.0],

    // Project Gamma ($8.00)
    [gammaId, 'i-0gamma109f', 'Amazon EC2', dateStr(1), 4.5],
    [gammaId, 'nat-gamma-01', 'Amazon VPC NAT Gateway', dateStr(todayDay), 3.5],

    // Unallocated untagged spend ($6.40)
    [null, 'untagged-snapshot-pool', 'Amazon S3 & Snapshots', dateStr(todayDay), 6.4],
  ];

  for (const [pid, rId, svc, uDate, amt] of costRows) {
    await exec(
      `INSERT INTO cost_records (id, project_id, resource_identifier, aws_service, usage_date, actual_cost, currency, data_source, is_estimated)
       VALUES ($1, $2, $3, $4, $5, $6, 'USD', 'demo', FALSE)`,
      [crypto.randomUUID(), pid, rId, svc, uDate, amt]
    );
  }

  // Optimization findings
  await exec(
    `INSERT INTO optimization_findings (id, project_id, resource_identifier, finding_type, problem_summary, evidence, recommendation, implementation_steps, potential_risks, estimated_savings, risk_level, requires_approval, ai_generated, status)
     VALUES
     ($1, $2, 'vol-0eco991b', 'unattached_ebs_volume', 'Unattached 80GB gp3 EBS volume idle for 21 days with zero I/O.', '{"attached":false,"unattachedDays":21,"volumeReadOps":0}'::jsonb, 'Snapshot and delete unattached EBS volume vol-0eco991b.', '["Create EBS snapshot","Verify no AMI dependency","Delete volume"]'::jsonb, 'Low risk once snapshot is verified.', 6.80, 'low', TRUE, FALSE, 'open'),
     ($3, $4, 'i-0beta4410e', 'idle_ec2_instance', 'c6i.large analytics node averaging 4.2% CPU across 12 days.', '{"avgCpuPercent":4.2,"maxCpuPercent":9.8,"observationDays":12}'::jsonb, 'Downsize c6i.large to t4g.medium Graviton or enable off-hours schedule.', '["Benchmark memory","Update Launch Template","Rolling replace"]'::jsonb, 'Low-medium: test batch latency on t4g.medium.', 18.20, 'low', TRUE, FALSE, 'open'),
     ($5, $6, 'nat-gamma-01', 'idle_nat_gateway', 'NAT Gateway in Project Gamma processed only 2KB in 7 days.', '{"activeConnections7d":0,"bytesProcessed7d":2048}'::jsonb, 'Remove idle NAT Gateway or use VPC Gateway Endpoint for S3/DynamoDB.', '["Verify private subnet route tables","Remove NAT Gateway"]'::jsonb, 'Outbound internet access from private subnet ceases.', 10.80, 'medium', TRUE, FALSE, 'open')`,
    [crypto.randomUUID(), ecoId, crypto.randomUUID(), betaId, crypto.randomUUID(), gammaId]
  );

  // Resource Actions & Alerts for Project Alpha
  await exec(
    `INSERT INTO budget_alerts (id, project_id, threshold, actual_cost, budget_amount, alert_type, status, message)
     VALUES ($1, $2, 130.00, 39.00, 30.00, 'protection_threshold_reached', 'active', $3)`,
    [
      crypto.randomUUID(),
      alphaId,
      'DEMO SIMULATION: Project Alpha reached 130% ($39.00 / $30.00) and entered Protected Mode.',
    ]
  );

  await exec(
    `INSERT INTO resource_actions (id, project_id, resource_identifier, action_type, previous_state, requested_state, execution_status, approved_by, reason, idempotency_key, aws_response, is_demo, completed_at)
     VALUES
     ($1, $2, 'i-0alpha771c', 'stop_compute', 'running', 'stopped', 'simulated', $3, 'DEMO SIMULATION: Autonomous Budget Guard stopped batch worker at 130% threshold.', 'demo-seed-alpha-771c', '{"demoSimulation":true}'::jsonb, TRUE, NOW()),
     ($4, $2, 'i-0alpha772d', 'stop_compute', 'running', 'stopped', 'simulated', $3, 'DEMO SIMULATION: Autonomous Budget Guard stopped staging API at 130% threshold.', 'demo-seed-alpha-772d', '{"demoSimulation":true}'::jsonb, TRUE, NOW())`,
    [crypto.randomUUID(), alphaId, userId, crypto.randomUUID()]
  );

  // Notifications
  await exec(
    `INSERT INTO notifications (id, user_id, project_id, title, description, severity, category)
     VALUES
     ($1, $2, $3, 'Project Alpha Entered Protected Mode (DEMO)', $8, 'critical', 'protection'),
     ($4, $2, $5, 'Unattached EBS Volume Detected in EcoTrack', $9, 'warning', 'optimization'),
     ($6, $2, $7, 'Right-sizing Opportunity in Project Beta', $10, 'info', 'optimization')`,
    [
      crypto.randomUUID(),
      userId,
      alphaId,
      crypto.randomUUID(),
      ecoId,
      crypto.randomUUID(),
      betaId,
      'Actual spend reached $39.00 against $30.00 budget (130%). 2 non-critical EC2 instances stopped; rds-alpha-core protected.',
      'vol-0eco991b has been unattached for 21 days. Est. savings: $6.80/mo.',
      'i-0beta4410e (c6i.large) averaged 4.2% CPU over 12 days. Est. savings: $18.20/mo.',
    ]
  );

  // Audit logs
  await exec(
    `INSERT INTO audit_logs (id, user_id, project_id, action, details, is_demo)
     VALUES
     ($1, $2, $3, 'DEMO_ENVIRONMENT_INITIALIZED', '{"projects":["EcoTrack","Project Alpha","Project Beta","Project Gamma"]}'::jsonb, TRUE),
     ($4, $2, $5, 'PROTECTION_MODE_ACTIVATED', '{"stoppedResources":["i-0alpha771c","i-0alpha772d"],"protectedResources":["rds-alpha-core"],"actualSpend":39.00,"budget":30.00}'::jsonb, TRUE)`,
    [crypto.randomUUID(), userId, ecoId, crypto.randomUUID(), alphaId]
  );

  return { ecoId, alphaId, betaId, gammaId, awsConnId };
}

export async function seedDemoDatabase() {
  await runMigrations();

  return withTransaction(async (client) => {
    const existing = await client.query('SELECT id FROM users WHERE email = $1', [DEMO_EMAIL]);
    if (existing.rows.length > 0) {
      return { seeded: false, userId: existing.rows[0].id, message: 'Demo environment already seeded.' };
    }

    const userId = crypto.randomUUID();
    const passwordHash = await bcrypt.hash(DEMO_PASSWORD, 10);
    await client.query(
      `INSERT INTO users (id, name, email, password_hash, role) VALUES ($1, $2, $3, $4, 'owner')`,
      [userId, 'CloudShield Demo Commander', DEMO_EMAIL, passwordHash]
    );

    const ids = await seedDemoUser(client, { userId, passwordHash });
    return { seeded: true, userId, ...ids };
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  seedDemoDatabase()
    .then((res) => {
      console.log('Seed complete:', JSON.stringify(res, null, 2));
      process.exit(0);
    })
    .catch((err) => {
      console.error('Seed failed:', err);
      process.exit(1);
    });
}

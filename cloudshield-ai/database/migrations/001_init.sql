-- CloudShield AI — Initial PostgreSQL Schema (Neon Serverless Compatible)

CREATE TABLE IF NOT EXISTS schema_migrations (
  id SERIAL PRIMARY KEY,
  filename TEXT NOT NULL UNIQUE,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'owner' CHECK (role IN ('owner', 'admin', 'member', 'viewer')),
  notification_preferences JSONB NOT NULL DEFAULT '{"budgetWarnings":true,"criticalAlerts":true,"optimizationFindings":true,"protectionActions":true,"restorationUpdates":true,"awsErrors":true}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS aws_connections (
  id UUID PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  account_identifier TEXT NOT NULL,
  account_alias TEXT NOT NULL DEFAULT 'AWS Account',
  role_arn TEXT NOT NULL,
  external_id_reference TEXT NOT NULL,
  region TEXT NOT NULL DEFAULT 'us-east-1',
  connection_status TEXT NOT NULL DEFAULT 'pending' CHECK (connection_status IN ('pending', 'connected', 'error', 'demo')),
  permissions_scope TEXT NOT NULL DEFAULT 'read_only' CHECK (permissions_scope IN ('read_only', 'read_and_protect')),
  is_demo BOOLEAN NOT NULL DEFAULT FALSE,
  last_sync_at TIMESTAMPTZ,
  last_error TEXT,
  sync_history JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS projects (
  id UUID PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  aws_connection_id UUID REFERENCES aws_connections(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  monthly_budget NUMERIC(12, 2) NOT NULL CHECK (monthly_budget >= 0),
  currency TEXT NOT NULL DEFAULT 'USD',
  environment TEXT NOT NULL DEFAULT 'production' CHECK (environment IN ('production', 'staging', 'development', 'sandbox')),
  criticality TEXT NOT NULL DEFAULT 'medium' CHECK (criticality IN ('low', 'medium', 'high', 'mission-critical')),
  protection_mode TEXT NOT NULL DEFAULT 'assisted' CHECK (protection_mode IN ('monitor', 'assisted', 'autonomous')),
  protection_threshold NUMERIC(6, 2) NOT NULL DEFAULT 130.00 CHECK (protection_threshold >= 100),
  warning_thresholds JSONB NOT NULL DEFAULT '[50,75,90,100,120,130]'::jsonb,
  tags JSONB NOT NULL DEFAULT '{}'::jsonb,
  status TEXT NOT NULL DEFAULT 'healthy' CHECK (status IN ('healthy', 'warning', 'critical', 'protected')),
  is_demo BOOLEAN NOT NULL DEFAULT FALSE,
  protected_at TIMESTAMPTZ,
  protected_reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS project_resources (
  id UUID PRIMARY KEY,
  project_id UUID REFERENCES projects(id) ON DELETE CASCADE,
  aws_connection_id UUID REFERENCES aws_connections(id) ON DELETE SET NULL,
  resource_identifier TEXT NOT NULL,
  resource_name TEXT NOT NULL DEFAULT '',
  resource_type TEXT NOT NULL,
  region TEXT NOT NULL DEFAULT 'us-east-1',
  tags JSONB NOT NULL DEFAULT '{}'::jsonb,
  criticality TEXT NOT NULL DEFAULT 'medium' CHECK (criticality IN ('low', 'medium', 'high', 'production-critical', 'shared')),
  lifecycle_status TEXT NOT NULL DEFAULT 'running' CHECK (lifecycle_status IN ('running', 'stopped', 'protected', 'unattached', 'idle', 'terminated')),
  estimated_monthly_cost NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (estimated_monthly_cost >= 0),
  utilization_metrics JSONB NOT NULL DEFAULT '{}'::jsonb,
  dependencies JSONB NOT NULL DEFAULT '[]'::jsonb,
  is_demo BOOLEAN NOT NULL DEFAULT FALSE,
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (project_id, resource_identifier)
);

CREATE TABLE IF NOT EXISTS cost_records (
  id UUID PRIMARY KEY,
  project_id UUID REFERENCES projects(id) ON DELETE CASCADE,
  resource_identifier TEXT,
  aws_service TEXT NOT NULL,
  usage_date DATE NOT NULL,
  actual_cost NUMERIC(12, 4) NOT NULL CHECK (actual_cost >= 0),
  currency TEXT NOT NULL DEFAULT 'USD',
  data_source TEXT NOT NULL DEFAULT 'demo' CHECK (data_source IN ('demo', 'cost_explorer', 'cur_export')),
  is_estimated BOOLEAN NOT NULL DEFAULT FALSE,
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS budget_history (
  id UUID PRIMARY KEY,
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  old_budget NUMERIC(12, 2) NOT NULL,
  new_budget NUMERIC(12, 2) NOT NULL,
  reason TEXT NOT NULL,
  is_temporary_exception BOOLEAN NOT NULL DEFAULT FALSE,
  exception_expires_at TIMESTAMPTZ,
  approved_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS budget_alerts (
  id UUID PRIMARY KEY,
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  threshold NUMERIC(6, 2) NOT NULL,
  actual_cost NUMERIC(12, 2) NOT NULL,
  budget_amount NUMERIC(12, 2) NOT NULL,
  alert_type TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'acknowledged', 'resolved')),
  message TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS optimization_findings (
  id UUID PRIMARY KEY,
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  resource_identifier TEXT NOT NULL,
  finding_type TEXT NOT NULL,
  problem_summary TEXT NOT NULL DEFAULT '',
  evidence JSONB NOT NULL DEFAULT '{}'::jsonb,
  recommendation TEXT NOT NULL,
  implementation_steps JSONB NOT NULL DEFAULT '[]'::jsonb,
  potential_risks TEXT NOT NULL DEFAULT '',
  estimated_savings NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (estimated_savings >= 0),
  risk_level TEXT NOT NULL DEFAULT 'low' CHECK (risk_level IN ('low', 'medium', 'high')),
  requires_approval BOOLEAN NOT NULL DEFAULT TRUE,
  ai_generated BOOLEAN NOT NULL DEFAULT FALSE,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'approved', 'dismissed', 'applied')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS protection_policies (
  id UUID PRIMARY KEY,
  project_id UUID NOT NULL UNIQUE REFERENCES projects(id) ON DELETE CASCADE,
  protection_mode TEXT NOT NULL DEFAULT 'assisted' CHECK (protection_mode IN ('monitor', 'assisted', 'autonomous')),
  threshold_percentage NUMERIC(6, 2) NOT NULL DEFAULT 130.00 CHECK (threshold_percentage >= 100),
  allowed_resource_types JSONB NOT NULL DEFAULT '["EC2","ECS","NAT_GATEWAY","ELB"]'::jsonb,
  allowlisted_resources JSONB NOT NULL DEFAULT '[]'::jsonb,
  protected_resources JSONB NOT NULL DEFAULT '[]'::jsonb,
  auto_action_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  execution_lock BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS resource_actions (
  id UUID PRIMARY KEY,
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  resource_identifier TEXT NOT NULL,
  action_type TEXT NOT NULL CHECK (action_type IN ('stop_compute', 'start_compute', 'detach_ebs', 'release_eip', 'scale_down', 'restore_compute')),
  previous_state TEXT NOT NULL,
  requested_state TEXT NOT NULL,
  execution_status TEXT NOT NULL DEFAULT 'pending_approval' CHECK (execution_status IN ('pending_approval', 'executing', 'succeeded', 'failed', 'simulated', 'rejected')),
  approved_by UUID REFERENCES users(id) ON DELETE SET NULL,
  reason TEXT NOT NULL,
  idempotency_key TEXT NOT NULL UNIQUE,
  aws_response JSONB NOT NULL DEFAULT '{}'::jsonb,
  is_demo BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  completed_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS ai_conversations (
  id UUID PRIMARY KEY,
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title TEXT NOT NULL DEFAULT 'Project Financial Assistant',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS ai_messages (
  id UUID PRIMARY KEY,
  conversation_id UUID NOT NULL REFERENCES ai_conversations(id) ON DELETE CASCADE,
  sender TEXT NOT NULL CHECK (sender IN ('user', 'assistant', 'system')),
  message TEXT NOT NULL,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS notifications (
  id UUID PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  project_id UUID REFERENCES projects(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  severity TEXT NOT NULL DEFAULT 'info' CHECK (severity IN ('info', 'warning', 'critical', 'success')),
  category TEXT NOT NULL DEFAULT 'system',
  read_status BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id UUID PRIMARY KEY,
  user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  project_id UUID REFERENCES projects(id) ON DELETE SET NULL,
  action TEXT NOT NULL,
  details JSONB NOT NULL DEFAULT '{}'::jsonb,
  is_demo BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

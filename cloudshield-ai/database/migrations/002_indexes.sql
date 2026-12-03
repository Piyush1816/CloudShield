-- CloudShield AI — Performance Indexes

CREATE INDEX IF NOT EXISTS idx_aws_connections_user ON aws_connections(user_id);
CREATE INDEX IF NOT EXISTS idx_projects_user ON projects(user_id);
CREATE INDEX IF NOT EXISTS idx_projects_status ON projects(status);
CREATE INDEX IF NOT EXISTS idx_project_resources_project ON project_resources(project_id);
CREATE INDEX IF NOT EXISTS idx_project_resources_status ON project_resources(lifecycle_status);
CREATE INDEX IF NOT EXISTS idx_cost_records_project_date ON cost_records(project_id, usage_date);
CREATE INDEX IF NOT EXISTS idx_cost_records_source ON cost_records(data_source);
CREATE INDEX IF NOT EXISTS idx_budget_history_project ON budget_history(project_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_budget_alerts_project ON budget_alerts(project_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_optimization_findings_project ON optimization_findings(project_id, status);
CREATE INDEX IF NOT EXISTS idx_resource_actions_project ON resource_actions(project_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_ai_conversations_project_user ON ai_conversations(project_id, user_id);
CREATE INDEX IF NOT EXISTS idx_ai_messages_conversation ON ai_messages(conversation_id, created_at ASC);
CREATE INDEX IF NOT EXISTS idx_notifications_user_read ON notifications(user_id, read_status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_user_project ON audit_logs(user_id, project_id, created_at DESC);

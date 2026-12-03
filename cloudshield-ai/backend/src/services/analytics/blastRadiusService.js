import { query } from '../../config/db.js';
import { roundCurrency } from '../billing/budgetEngine.js';

/**
 * Graph-based Cross-Project Blast-Radius & Dependency Analyser.
 * Clearly separates verified dependencies from inferred shared-resource dependencies.
 */
export async function analyzeCrossProjectBlastRadius(userId) {
  const projRes = await query('SELECT * FROM projects WHERE user_id = $1 ORDER BY created_at ASC', [userId]);
  const projects = projRes.rows;

  const resRows = await query(
    `SELECT pr.*, p.name AS project_name, p.status AS project_status
     FROM project_resources pr
     JOIN projects p ON p.id = pr.project_id
     WHERE p.user_id = $1`,
    [userId]
  );
  const resources = resRows.rows;

  const nodes = [];
  const edges = [];

  for (const p of projects) {
    nodes.push({
      id: `project:${p.id}`,
      kind: 'project',
      label: p.name,
      status: p.status,
      environment: p.environment,
      criticality: p.criticality,
      budget: Number(p.monthly_budget),
      isDemo: p.is_demo,
    });
  }

  const sharedInfraIndex = new Map();

  for (const r of resources) {
    const resNodeId = `resource:${r.id}`;
    nodes.push({
      id: resNodeId,
      kind: 'resource',
      resourceType: r.resource_type,
      label: r.resource_name || r.resource_identifier,
      identifier: r.resource_identifier,
      status: r.lifecycle_status,
      criticality: r.criticality,
      cost: Number(r.estimated_monthly_cost),
      projectId: r.project_id,
      projectName: r.project_name,
    });

    edges.push({
      from: `project:${r.project_id}`,
      to: resNodeId,
      relation: 'owns',
      verified: true,
    });

    const deps = Array.isArray(r.dependencies) ? r.dependencies : [];
    for (const dep of deps) {
      const depTarget = typeof dep === 'string' ? dep : dep.target;
      const isVerified = typeof dep === 'object' ? Boolean(dep.verified) : true;
      const targetRes = resources.find((cand) => cand.resource_identifier === depTarget);
      if (targetRes) {
        edges.push({
          from: resNodeId,
          to: `resource:${targetRes.id}`,
          relation: 'depends_on',
          verified: isVerified,
          inferred: !isVerified,
        });
      }
      // Track shared cross-project references
      if (depTarget) {
        if (!sharedInfraIndex.has(depTarget)) sharedInfraIndex.set(depTarget, new Set());
        sharedInfraIndex.get(depTarget).add(r.project_name);
      }
    }

    if (r.criticality === 'shared') {
      if (!sharedInfraIndex.has(r.resource_identifier)) sharedInfraIndex.set(r.resource_identifier, new Set());
      sharedInfraIndex.get(r.resource_identifier).add(r.project_name);
    }
  }

  // Build blast-radius risk assessments for projects in critical or protected status
  const riskAssessments = [];
  for (const p of projects) {
    const pResources = resources.filter((r) => r.project_id === p.id);
    const sharedByThis = pResources.filter((r) => r.criticality === 'shared');
    const impactedProjects = new Set();

    for (const r of resources) {
      if (r.project_id === p.id) continue;
      const deps = Array.isArray(r.dependencies) ? r.dependencies : [];
      for (const d of deps) {
        const target = typeof d === 'string' ? d : d.target;
        if (pResources.some((pr) => pr.resource_identifier === target)) {
          impactedProjects.add(r.project_name);
        }
      }
    }

    const totalResourceCost = roundCurrency(pResources.reduce((s, r) => s + Number(r.estimated_monthly_cost), 0));
    riskAssessments.push({
      projectId: p.id,
      projectName: p.name,
      status: p.status,
      totalResourceMonthlyRunRate: totalResourceCost,
      sharedResourcesOwned: sharedByThis.map((r) => r.resource_identifier),
      downstreamImpactedProjects: [...impactedProjects],
      isolationRecommendations:
        impactedProjects.size > 0 || sharedByThis.length > 0
          ? [
              'Separate shared load balancers or databases into a dedicated Shared-Infra AWS account.',
              'Tag shared dependencies with CloudShield criticality="shared" to prevent cascading shutdowns.',
            ]
          : ['Project compute and storage are well-isolated; maintain tag boundaries.'],
    });
  }

  return {
    nodes,
    edges,
    riskAssessments,
  };
}

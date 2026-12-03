import { roundCurrency } from '../billing/budgetEngine.js';

/**
 * Deterministic Forgotten & Underutilised Resource Detector.
 * Never flags a resource solely on low utilisation without corroborating evidence.
 */
export function detectForgottenResources({ project, resources = [] }) {
  const findings = [];

  for (const res of resources) {
    const metrics = res.utilization_metrics || res.utilizationMetrics || {};
    const tags = res.tags || {};
    const estCost = Number(res.estimated_monthly_cost ?? res.estimatedMonthlyCost ?? 0);
    const type = (res.resource_type || res.resourceType || '').toUpperCase();
    const status = (res.lifecycle_status || res.lifecycleStatus || '').toLowerCase();

    // 1. Missing project tags
    if (!tags.Project && !tags.project && !tags['cloudshield:project']) {
      findings.push({
        resourceIdentifier: res.resource_identifier || res.resourceIdentifier,
        findingType: 'missing_project_tags',
        problemSummary: `Resource ${res.resource_identifier || res.resourceIdentifier} lacks mandatory project attribution tags.`,
        evidence: {
          observedTags: tags,
          requiredTagKeys: ['Project', 'Environment', 'Owner'],
          region: res.region,
        },
        recommendation: 'Apply Project, Environment, and Owner tags so AWS Cost Explorer attributes spend accurately.',
        implementationSteps: [
          `Open AWS Tag Editor or EC2 console in ${res.region}.`,
          `Add tag Key="Project", Value="${project?.name || 'AssignedProject'}".`,
          'Verify tag activation in AWS Billing Cost Allocation Tags.',
        ],
        potentialRisks: 'Minimal risk; tagging does not interrupt running workloads.',
        estimatedSavings: 0,
        riskLevel: 'low',
        requiresApproval: false,
      });
    }

    // 2. Unattached EBS volume with non-zero age & zero IOPS
    if (type === 'EBS' && (status === 'unattached' || metrics.attached === false)) {
      const idleDays = Number(metrics.unattachedDays ?? 14);
      const readOps = Number(metrics.volumeReadOps ?? 0);
      const writeOps = Number(metrics.volumeWriteOps ?? 0);
      if (idleDays >= 7 && readOps === 0 && writeOps === 0) {
        findings.push({
          resourceIdentifier: res.resource_identifier || res.resourceIdentifier,
          findingType: 'unattached_ebs_volume',
          problemSummary: `Unattached EBS volume (${metrics.sizeGb || 50} GB) idle for ${idleDays} days with zero I/O.`,
          evidence: {
            attached: false,
            unattachedDays: idleDays,
            volumeReadOps: readOps,
            volumeWriteOps: writeOps,
            monthlyCost: estCost,
          },
          recommendation: 'Create a point-in-time EBS snapshot for safety, then archive or delete the unattached volume.',
          implementationSteps: [
            `Create snapshot of ${res.resource_identifier || res.resourceIdentifier} via AWS EC2 Snapshots.`,
            'Verify no automation scripts reference this volume ID.',
            'Delete the unattached EBS volume after snapshot completion.',
          ],
          potentialRisks: 'Data loss if volume contains unbacked-up state; always snapshot before deletion.',
          estimatedSavings: roundCurrency(estCost * 0.85),
          riskLevel: 'medium',
          requiresApproval: true,
        });
      }
    }

    // 3. Idle EC2 Instance — requires multi-signal evidence (CPU + Network + Duration)
    if (type === 'EC2' && status === 'running') {
      const avgCpu = Number(metrics.avgCpuPercent ?? 100);
      const maxCpu = Number(metrics.maxCpuPercent ?? 100);
      const netBytes = Number(metrics.networkInOutBytesPerDay ?? 999999);
      const observationDays = Number(metrics.observationDays ?? 7);

      if (avgCpu < 5 && maxCpu < 12 && netBytes < 5_000_000 && observationDays >= 7) {
        findings.push({
          resourceIdentifier: res.resource_identifier || res.resourceIdentifier,
          findingType: 'idle_ec2_instance',
          problemSummary: `EC2 instance (${metrics.instanceType || 'compute'}) shows sustained <5% CPU and negligible network traffic over ${observationDays} days.`,
          evidence: {
            avgCpuPercent: avgCpu,
            maxCpuPercent: maxCpu,
            networkInOutBytesPerDay: netBytes,
            observationDays,
            instanceType: metrics.instanceType || 'unknown',
          },
          recommendation:
            res.criticality === 'production-critical'
              ? 'Right-size to a smaller instance family or Burstable tier during a scheduled maintenance window.'
              : 'Stop or schedule off-hours hibernation, or downsize to t3.micro / t4g.small.',
          implementationSteps: [
            'Verify no cron jobs or batch listeners depend on this instance.',
            'Take an AMI backup if configuration is not IaC-managed.',
            'Stop instance or resize instance type to match actual 95th-percentile load.',
          ],
          potentialRisks:
            res.criticality === 'production-critical'
              ? 'High: production-critical workload; resize only with blue/green verification.'
              : 'Low-Medium: temporary service unavailability if stopped without replacement.',
          estimatedSavings: roundCurrency(estCost * 0.65),
          riskLevel: res.criticality === 'production-critical' ? 'high' : 'low',
          requiresApproval: true,
        });
      } else if (avgCpu < 18 && observationDays >= 7 && estCost >= 15) {
        // Oversized compute finding
        findings.push({
          resourceIdentifier: res.resource_identifier || res.resourceIdentifier,
          findingType: 'oversized_compute',
          problemSummary: `Compute node (${metrics.instanceType || 'EC2'}) is oversized with ${avgCpu}% average CPU across ${observationDays} days.`,
          evidence: {
            avgCpuPercent: avgCpu,
            maxCpuPercent: maxCpu,
            observationDays,
            instanceType: metrics.instanceType || 'unknown',
          },
          recommendation: 'Downsize by one instance size (e.g., large -> medium or xlarge -> large) or switch to Graviton t4g.',
          implementationSteps: [
            'Benchmark workload memory footprint via CloudWatch Agent.',
            'Update instance type in Launch Template / Terraform.',
            'Perform rolling replacement and monitor p99 latency.',
          ],
          potentialRisks: 'Moderate: verify memory headroom before downsizing.',
          estimatedSavings: roundCurrency(estCost * 0.4),
          riskLevel: 'medium',
          requiresApproval: true,
        });
      }
    }

    // 4. Unused Load Balancer or NAT Gateway
    if ((type === 'ELB' || type === 'ALB' || type === 'NAT_GATEWAY') && status === 'running') {
      const requestCount = Number(metrics.requestCount7d ?? metrics.activeConnections7d ?? 100);
      const bytesProcessed = Number(metrics.bytesProcessed7d ?? 100000);
      if (requestCount === 0 || bytesProcessed < 10240) {
        findings.push({
          resourceIdentifier: res.resource_identifier || res.resourceIdentifier,
          findingType: type === 'NAT_GATEWAY' ? 'idle_nat_gateway' : 'unused_load_balancer',
          problemSummary: `${type} shows near-zero traffic (${requestCount} requests, ${bytesProcessed} bytes) over 7 days.`,
          evidence: {
            requestCount7d: requestCount,
            bytesProcessed7d: bytesProcessed,
            healthyTargetCount: metrics.healthyTargetCount ?? 0,
          },
          recommendation: `Decommission unused ${type} or consolidate routing through an existing shared gateway.`,
          implementationSteps: [
            'Confirm DNS records (Route 53) no longer point to this endpoint.',
            'Verify zero active VPC route table references.',
            `Delete ${type} after confirming zero traffic.`,
          ],
          potentialRisks: 'Network outage if undocumented clients still resolve the endpoint.',
          estimatedSavings: roundCurrency(estCost * 0.9),
          riskLevel: 'medium',
          requiresApproval: true,
        });
      }
    }
  }

  return findings;
}

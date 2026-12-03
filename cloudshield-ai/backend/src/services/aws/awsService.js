import { STSClient, AssumeRoleCommand, GetCallerIdentityCommand } from '@aws-sdk/client-sts';
import { CostExplorerClient, GetCostAndUsageCommand } from '@aws-sdk/client-cost-explorer';
import { CloudWatchClient, GetMetricStatisticsCommand } from '@aws-sdk/client-cloudwatch';
import {
  EC2Client,
  DescribeInstancesCommand,
  DescribeVolumesCommand,
  StopInstancesCommand,
  StartInstancesCommand,
} from '@aws-sdk/client-ec2';
import { ElasticLoadBalancingV2Client, DescribeLoadBalancersCommand } from '@aws-sdk/client-elastic-load-balancing-v2';
import { config } from '../../config/env.js';
import { AppError } from '../../utils/errors.js';

/**
 * Generates least-privilege IAM policy templates for the AWS Connection Wizard.
 * Strictly separates read-only discovery from explicit resource protection actions.
 */
export function getIamOnboardingTemplates(externalId) {
  return {
    trustPolicy: {
      Version: '2012-10-17',
      Statement: [
        {
          Effect: 'Allow',
          Principal: {
            AWS: 'arn:aws:iam::CLOUDSHIELD_ACCOUNT_ID:root',
          },
          Action: 'sts:AssumeRole',
          Condition: {
            StringEquals: {
              'sts:ExternalId': externalId,
            },
          },
        },
      ],
    },
    readOnlyMonitoringPolicy: {
      Version: '2012-10-17',
      Statement: [
        {
          Sid: 'CloudShieldReadOnlyDiscoveryAndBilling',
          Effect: 'Allow',
          Action: [
            'ce:GetCostAndUsage',
            'ce:GetCostForecast',
            'cloudwatch:GetMetricStatistics',
            'cloudwatch:ListMetrics',
            'ec2:DescribeInstances',
            'ec2:DescribeVolumes',
            'ec2:DescribeNatGateways',
            'ec2:DescribeRegions',
            'elasticloadbalancing:DescribeLoadBalancers',
            'elasticloadbalancing:DescribeTargetHealth',
            'tag:GetResources',
          ],
          Resource: '*',
        },
      ],
    },
    optionalProtectionPolicy: {
      Version: '2012-10-17',
      Statement: [
        {
          Sid: 'CloudShieldScopedReversibleComputeProtection',
          Effect: 'Allow',
          Action: ['ec2:StopInstances', 'ec2:StartInstances'],
          Resource: '*',
          Condition: {
            StringEquals: {
              'aws:ResourceTag/CloudShieldEligible': 'true',
            },
          },
        },
      ],
    },
    disclaimer:
      'Budget thresholds and CloudShield protection actions do not guarantee AWS will suspend or restrict your AWS account. Cost Explorer data typically lags 8–24 hours behind real-time usage.',
  };
}

/**
 * Assumes a cross-account IAM Role using temporary STS credentials.
 * Credentials remain strictly in memory for the duration of the sync/action.
 */
async function assumeCrossAccountRole({ roleArn, externalId, region = config.awsRegion }) {
  if (!roleArn || !roleArn.startsWith('arn:aws:iam::')) {
    throw new AppError('Invalid IAM Role ARN format. Expected arn:aws:iam::<account-id>:role/<role-name>.', 400, 'INVALID_ROLE_ARN');
  }

  const sts = new STSClient({ region });
  const command = new AssumeRoleCommand({
    RoleArn: roleArn,
    RoleSessionName: `CloudShieldSession-${Date.now()}`,
    ExternalId: externalId,
    DurationSeconds: 900,
  });

  const resp = await sts.send(command);
  if (!resp?.Credentials) {
    throw new AppError('AWS STS AssumeRole did not return temporary credentials.', 502, 'AWS_ASSUME_ROLE_FAILED');
  }

  return {
    accessKeyId: resp.Credentials.AccessKeyId,
    secretAccessKey: resp.Credentials.SecretAccessKey,
    sessionToken: resp.Credentials.SessionToken,
    expiration: resp.Credentials.Expiration,
  };
}

/**
 * Validates a live AWS connection via STS AssumeRole + GetCallerIdentity.
 */
export async function validateAwsConnection({ roleArn, externalId, region = config.awsRegion }) {
  const credentials = await assumeCrossAccountRole({ roleArn, externalId, region });
  const sts = new STSClient({ region, credentials });
  const identity = await sts.send(new GetCallerIdentityCommand({}));
  return {
    accountId: identity.Account,
    arn: identity.Arn,
    validatedAt: new Date().toISOString(),
    dataFreshnessNote: 'Connected via temporary STS credentials (15m TTL).',
  };
}

/**
 * Discovers EC2, EBS, and ELBv2 resources + CloudWatch CPU metrics from a connected AWS account.
 */
export async function discoverAwsResources({ roleArn, externalId, region = config.awsRegion }) {
  const credentials = await assumeCrossAccountRole({ roleArn, externalId, region });
  const ec2 = new EC2Client({ region, credentials });
  const cw = new CloudWatchClient({ region, credentials });
  const elb = new ElasticLoadBalancingV2Client({ region, credentials });

  const discovered = [];

  // EC2 instances
  const ec2Resp = await ec2.send(new DescribeInstancesCommand({}));
  const now = new Date();
  const sevenDaysAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);

  for (const res of ec2Resp.Reservations || []) {
    for (const inst of res.Instances || []) {
      const tags = Object.fromEntries((inst.Tags || []).map((t) => [t.Key, t.Value]));
      let avgCpu = null;
      try {
        const cpuStats = await cw.send(
          new GetMetricStatisticsCommand({
            Namespace: 'AWS/EC2',
            MetricName: 'CPUUtilization',
            Dimensions: [{ Name: 'InstanceId', Value: inst.InstanceId }],
            StartTime: sevenDaysAgo,
            EndTime: now,
            Period: 86400,
            Statistics: ['Average'],
          })
        );
        const dps = cpuStats.Datapoints || [];
        if (dps.length > 0) {
          avgCpu = Number((dps.reduce((s, d) => s + (d.Average || 0), 0) / dps.length).toFixed(2));
        }
      } catch {
        // Non-fatal if CloudWatch metrics unavailable
      }

      discovered.push({
        resourceIdentifier: inst.InstanceId,
        resourceName: tags.Name || inst.InstanceId,
        resourceType: 'EC2',
        region,
        tags,
        lifecycleStatus: inst.State?.Name === 'running' ? 'running' : inst.State?.Name === 'stopped' ? 'stopped' : 'idle',
        utilizationMetrics: {
          instanceType: inst.InstanceType,
          avgCpuPercent: avgCpu,
          observationDays: 7,
        },
      });
    }
  }

  // EBS Volumes
  const volResp = await ec2.send(new DescribeVolumesCommand({}));
  for (const vol of volResp.Volumes || []) {
    const tags = Object.fromEntries((vol.Tags || []).map((t) => [t.Key, t.Value]));
    const attached = (vol.Attachments || []).length > 0;
    discovered.push({
      resourceIdentifier: vol.VolumeId,
      resourceName: tags.Name || vol.VolumeId,
      resourceType: 'EBS',
      region,
      tags,
      lifecycleStatus: attached ? 'running' : 'unattached',
      utilizationMetrics: {
        attached,
        sizeGb: vol.Size,
        volumeType: vol.VolumeType,
      },
    });
  }

  // Load Balancers
  const elbResp = await elb.send(new DescribeLoadBalancersCommand({}));
  for (const lb of elbResp.LoadBalancers || []) {
    discovered.push({
      resourceIdentifier: lb.LoadBalancerName,
      resourceName: lb.LoadBalancerName,
      resourceType: 'ELB',
      region,
      tags: {},
      lifecycleStatus: lb.State?.Code === 'active' ? 'running' : 'idle',
      utilizationMetrics: {
        type: lb.Type,
        scheme: lb.Scheme,
      },
    });
  }

  return discovered;
}

/**
 * Fetches actual AWS Cost Explorer daily spend grouped by SERVICE.
 */
export async function fetchAwsCostExplorerData({ roleArn, externalId, region = 'us-east-1', startDate, endDate }) {
  const credentials = await assumeCrossAccountRole({ roleArn, externalId, region });
  const ce = new CostExplorerClient({ region: 'us-east-1', credentials });

  const resp = await ce.send(
    new GetCostAndUsageCommand({
      TimePeriod: { Start: startDate, End: endDate },
      Granularity: 'DAILY',
      Metrics: ['UnblendedCost'],
      GroupBy: [{ Type: 'DIMENSION', Key: 'SERVICE' }],
    })
  );

  const records = [];
  for (const day of resp.ResultsByTime || []) {
    for (const grp of day.Groups || []) {
      const amount = Number(grp.Metrics?.UnblendedCost?.Amount || 0);
      if (amount > 0) {
        records.push({
          usageDate: day.TimePeriod.Start,
          awsService: grp.Keys?.[0] || 'AWS Service',
          actualCost: amount,
          currency: grp.Metrics?.UnblendedCost?.Unit || 'USD',
          dataSource: 'cost_explorer',
          isEstimated: Boolean(day.Estimated),
        });
      }
    }
  }

  return {
    records,
    syncedAt: new Date().toISOString(),
    freshnessNote: 'AWS Cost Explorer data is authoritative billing telemetry (typically delayed 8-24h by AWS).',
  };
}

/**
 * Stops a live EC2 instance ONLY when authorized and confirmed by AWS EC2 API.
 */
export async function executeLiveEc2Stop({ roleArn, externalId, region, instanceId }) {
  const credentials = await assumeCrossAccountRole({ roleArn, externalId, region });
  const ec2 = new EC2Client({ region, credentials });
  const resp = await ec2.send(new StopInstancesCommand({ InstanceIds: [instanceId] }));
  const stateChange = resp.StoppingInstances?.[0];
  if (!stateChange) {
    throw new AppError(`AWS EC2 StopInstances returned no state transition for ${instanceId}.`, 502, 'AWS_ACTION_UNCONFIRMED');
  }
  return {
    instanceId,
    previousState: stateChange.PreviousState?.Name || 'unknown',
    currentState: stateChange.CurrentState?.Name || 'stopping',
    awsConfirmed: true,
  };
}

/**
 * Starts a live EC2 instance ONLY when authorized and confirmed by AWS EC2 API.
 */
export async function executeLiveEc2Start({ roleArn, externalId, region, instanceId }) {
  const credentials = await assumeCrossAccountRole({ roleArn, externalId, region });
  const ec2 = new EC2Client({ region, credentials });
  const resp = await ec2.send(new StartInstancesCommand({ InstanceIds: [instanceId] }));
  const stateChange = resp.StartingInstances?.[0];
  if (!stateChange) {
    throw new AppError(`AWS EC2 StartInstances returned no state transition for ${instanceId}.`, 502, 'AWS_ACTION_UNCONFIRMED');
  }
  return {
    instanceId,
    previousState: stateChange.PreviousState?.Name || 'unknown',
    currentState: stateChange.CurrentState?.Name || 'pending',
    awsConfirmed: true,
  };
}

import { z } from 'zod';
import { AppError } from '../utils/errors.js';

export function validateBody(schema) {
  return (req, _res, next) => {
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return next(new AppError('Validation failed.', 400, 'VALIDATION_ERROR', parsed.error.issues));
    }
    req.body = parsed.data;
    return next();
  };
}

export const registerSchema = z.object({
  name: z.string().trim().min(2).max(100),
  email: z.string().trim().email().toLowerCase(),
  password: z.string().min(8).max(128),
  seedDemoProjects: z.boolean().optional(),
});

export const loginSchema = z.object({
  email: z.string().trim().email().toLowerCase(),
  password: z.string().min(1),
});

export const projectCreateSchema = z.object({
  name: z.string().trim().min(2).max(100),
  description: z.string().max(1000).optional().default(''),
  monthlyBudget: z.number().positive(),
  currency: z.string().length(3).optional().default('USD'),
  environment: z.enum(['production', 'staging', 'development', 'sandbox']).optional().default('production'),
  criticality: z.enum(['low', 'medium', 'high', 'mission-critical']).optional().default('medium'),
  protectionMode: z.enum(['monitor', 'assisted', 'autonomous']).optional().default('assisted'),
  protectionThreshold: z.number().min(100).max(500).optional().default(130),
  tags: z.record(z.string()).optional().default({}),
  awsConnectionId: z.string().uuid().nullable().optional(),
});

export const projectUpdateSchema = projectCreateSchema.partial();

export const budgetUpdateSchema = z.object({
  monthlyBudget: z.number().positive(),
  reason: z.string().trim().min(3).max(500),
  isTemporaryException: z.boolean().optional().default(false),
  exceptionExpiresAt: z.string().datetime().nullable().optional(),
  warningThresholds: z.array(z.number().min(1).max(500)).optional(),
});

export const awsConnectSchema = z.object({
  accountIdentifier: z.string().regex(/^\d{12}$/, 'AWS Account ID must be 12 digits'),
  accountAlias: z.string().trim().min(2).max(80).optional().default('AWS Account'),
  roleArn: z.string().trim().startsWith('arn:aws:iam::'),
  externalIdReference: z.string().trim().min(8).max(128),
  region: z.string().trim().min(4).max(32).optional().default('us-east-1'),
  permissionsScope: z.enum(['read_only', 'read_and_protect']).optional().default('read_only'),
  validateLive: z.boolean().optional().default(false),
});

export const protectionPolicyUpdateSchema = z.object({
  protectionMode: z.enum(['monitor', 'assisted', 'autonomous']),
  thresholdPercentage: z.number().min(100).max(500).optional().default(130),
  allowedResourceTypes: z.array(z.string()).optional(),
  allowlistedResources: z.array(z.string()).optional(),
  protectedResources: z.array(z.string()).optional(),
  autoActionEnabled: z.boolean().optional(),
});

export const protectionApproveSchema = z.object({
  resourceIdentifiers: z.array(z.string()).optional().default([]),
  reason: z.string().trim().min(3).max(500).optional().default('Operator approved protection shutdown.'),
});

export const restoreApproveSchema = z.object({
  newBudget: z.number().positive().nullable().optional(),
  budgetRevisionReason: z.string().max(500).optional().default(''),
  isTemporaryException: z.boolean().optional().default(false),
  exceptionExpiresAt: z.string().datetime().nullable().optional(),
  resourceIdentifiers: z.array(z.string()).optional().default([]),
  applyOptimisationFirst: z.boolean().optional().default(false),
});

export const aiChatSchema = z.object({
  message: z.string().trim().min(1).max(4000),
  conversationId: z.string().uuid().optional(),
});

export const simulateSpendSchema = z.object({
  projectId: z.string().uuid(),
  targetPercentage: z.number().min(1).max(300).optional(),
  addAmount: z.number().positive().max(10000).optional(),
});

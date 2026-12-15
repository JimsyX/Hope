import { z } from 'zod';
import { BrandIdSchema } from './common.ts';
import { PermissionKindSchema } from './permissions.ts';

/** Qui agit. Seul un humain peut décider d'une approbation. */
export const ActorSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('human'), userId: z.string().min(1) }),
  z.strictObject({
    kind: z.literal('agent'),
    role: z.enum(['architect', 'developer', 'analyst', 'tester', 'optimizer', 'maintainer']),
    sessionId: z.string().min(1),
  }),
  z.strictObject({ kind: z.literal('module'), moduleId: z.string().min(1) }),
  z.strictObject({ kind: z.literal('system'), id: z.string().min(1) }),
]);
export type Actor = z.infer<typeof ActorSchema>;
export type ActorKind = Actor['kind'];
export type HumanActor = Extract<Actor, { kind: 'human' }>;

/** Sur quoi porte l'action. La marque isole les données et les permissions. */
export const ScopeSchema = z.strictObject({
  brand: BrandIdSchema,
  target: z.string().min(1),
  projectId: z.string().min(1).optional(),
});
export type Scope = z.infer<typeof ScopeSchema>;

export const DecisionSchema = z.enum(['allow', 'ask', 'deny']);
export type Decision = z.infer<typeof DecisionSchema>;

/** Règle choisie par l'utilisateur pour assouplir ou durcir la politique par défaut. */
export const ControlRuleSchema = z.strictObject({
  kind: PermissionKindSchema,
  decision: DecisionSchema,
  /** Limite la règle à un type d'acteur (absent = tous). */
  actorKind: z.enum(['human', 'agent', 'module', 'system']).optional(),
  /** Limite la règle à une cible précise (absent = toutes). */
  target: z.string().min(1).optional(),
});
export type ControlRule = z.infer<typeof ControlRuleSchema>;

export const ApprovalStatusSchema = z.enum(['pending', 'approved', 'rejected', 'expired']);
export type ApprovalStatus = z.infer<typeof ApprovalStatusSchema>;

export const ApprovalRequestSchema = z.strictObject({
  id: z.string().min(1),
  actor: ActorSchema,
  kind: PermissionKindSchema,
  scope: ScopeSchema,
  reason: z.string().min(1),
  details: z.record(z.string(), z.unknown()).optional(),
  createdAt: z.string(),
  expiresAt: z.string(),
  status: ApprovalStatusSchema,
  decidedBy: z.string().optional(),
  decidedAt: z.string().optional(),
  note: z.string().optional(),
});
export type ApprovalRequest = z.infer<typeof ApprovalRequestSchema>;

/** Autorisation à usage unique, limitée à une action, une portée et une durée. */
export interface ApprovalGrant {
  token: string;
  requestId: string;
  kind: z.infer<typeof PermissionKindSchema>;
  scope: Scope;
  expiresAt: string;
}

export const AUDIT_EVENT_TYPES = [
  'allowed',
  'denied',
  'requested',
  'approved',
  'rejected',
  'expired',
  'grant.used',
  'grant.refused',
  'decision.refused',
  'rule.changed',
] as const;
export const AuditEventTypeSchema = z.enum(AUDIT_EVENT_TYPES);
export type AuditEventType = z.infer<typeof AuditEventTypeSchema>;

/** Entrée du journal : chaînée à la précédente par son empreinte (toute modification se voit). */
export const AuditEntrySchema = z.strictObject({
  seq: z.number().int().nonnegative(),
  at: z.string(),
  type: AuditEventTypeSchema,
  actor: z.string(),
  kind: z.string().optional(),
  target: z.string().optional(),
  requestId: z.string().optional(),
  note: z.string().optional(),
  prev: z.string(),
  hash: z.string().regex(/^[0-9a-f]{64}$/),
});
export type AuditEntry = z.infer<typeof AuditEntrySchema>;

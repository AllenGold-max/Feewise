import { z } from 'zod';

// Sign-in, invites, people and the audit log (PLAN.md §9).

export const MIN_PASSWORD_LENGTH = 10;

const email = z
  .string()
  .trim()
  .toLowerCase()
  .email('Enter an email address like name@school.com')
  .max(254);
const password = z
  .string()
  .min(MIN_PASSWORD_LENGTH, `Use at least ${MIN_PASSWORD_LENGTH} characters`)
  .max(200);

export const loginSchema = z.object({
  email,
  password: z.string().min(1, 'Enter your password').max(200),
});
export type LoginInput = z.infer<typeof loginSchema>;

export const schoolRoleSchema = z.enum(['PROPRIETOR', 'BURSAR']);
export type SchoolRole = z.infer<typeof schoolRoleSchema>;
export type AnyRole = 'OPERATOR' | SchoolRole;

export const createInviteSchema = z.object({ email, role: schoolRoleSchema });
export type CreateInvite = z.infer<typeof createInviteSchema>;

/** Invite links carry 32 random bytes, base64url. */
export const inviteTokenSchema = z.string().regex(/^[A-Za-z0-9_-]{43}$/, 'That link isn’t valid');

/** `name` is needed only when the invite creates a new account; an existing account keeps its name. */
export const acceptInviteSchema = z.object({
  name: z.string().trim().min(2, 'Enter your name').max(120).optional(),
  password,
});
export type AcceptInvite = z.infer<typeof acceptInviteSchema>;

export const confirmSchoolNameSchema = z.object({ schoolName: z.string().trim().min(1).max(200) });
export type ConfirmSchoolName = z.infer<typeof confirmSchoolNameSchema>;

export const auditQuerySchema = z.object({
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(50),
  action: z
    .string()
    .regex(/^[a-z_.]{1,60}$/)
    .optional(),
  /** Only what Feewise operators did. */
  by: z.enum(['operator']).optional(),
});
export type AuditQuery = z.infer<typeof auditQuerySchema>;

export const userIdSchema = z.string().uuid();
export const inviteIdSchema = z.string().uuid();

/** An operator's access to a school (PLAN.md §9): the proprietor approves it, for a limited time. */
export type OperatorAccessStatus = 'ACTIVE' | 'PENDING' | 'EXPIRED' | 'DECLINED' | 'REMOVED';
export type OperatorAccess = { status: OperatorAccessStatus; until: string | null };

/** Days a proprietor can approve an operator for; a new school gives its operator the longer one. */
export const OPERATOR_ACCESS_DAYS = [7, 30] as const;
export const ONBOARDING_ACCESS_DAYS = 30;
export const approveOperatorSchema = z.object({
  days: z.union([z.literal(7), z.literal(30)]),
});
export type ApproveOperator = z.infer<typeof approveOperatorSchema>;

/** For operators, `access` says whether they can open the school now. */
export type MeSchool = { slug: string; name: string; role: AnyRole; access?: OperatorAccess };
export type Me = {
  user: { id: string; name: string; email: string };
  platformRole: 'OPERATOR' | null;
  schools: MeSchool[];
};

export type InvitePreview = {
  schoolName: string;
  email: string;
  role: SchoolRole;
  hasAccount: boolean;
};

export type Member = { userId: string; name: string; email: string; role: AnyRole; isYou: boolean };
/** A Feewise operator and their access to this school. */
export type OperatorMember = {
  userId: string;
  name: string;
  email: string;
  access: OperatorAccess;
  requestedAt: string;
};
export type PendingInvite = { id: string; email: string; role: SchoolRole; expiresAt: string };
export type People = {
  members: Member[];
  operators: OperatorMember[];
  invites: PendingInvite[];
  canManage: boolean;
  /** Only proprietors approve or remove operators. */
  canDecideOperators: boolean;
};
export type CreatedInvite = PendingInvite & { url: string };

export type AuditEntryView = {
  id: string;
  at: string;
  action: string;
  actorName: string | null;
  /** Done by a Feewise operator rather than the school's own staff. */
  byOperator: boolean;
  entityType: string;
  entityId: string | null;
  meta: Record<string, string | number | boolean | null>;
};
export type AuditPage = { items: AuditEntryView[]; total: number; page: number; pageSize: number };

export type DeleteRequest = {
  requestedAt: string | null;
  requestedByName: string | null;
  schoolName: string;
};

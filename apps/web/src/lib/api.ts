import type {
  AcceptInvite,
  NextTermInput,
  NextTermPreview,
  SchoolSetup,
  ApproveOperator,
  ChangePassword,
  ConfirmRosterImport,
  CreatedSchool,
  CreateSchool,
  RosterImportDetail,
  RosterImportSummary,
  RosterMapping,
  RosterPreview,
  AuditPage,
  ConfirmSchoolName,
  ConfirmStatementImport,
  CreatedInvite,
  CreateInvite,
  DeleteRequest,
  InvitePreview,
  LoginInput,
  Me,
  People,
  DebtorList,
  DecisionResult,
  GenerateReport,
  Reminder,
  ReportDetail,
  ReportListItem,
  ReviewDecision,
  FeeSchedule,
  ImportDetail,
  ImportPreview,
  ImportSummary,
  MatchRunSummary,
  RecordPayment,
  RecordedPayment,
  SchoolOverview,
  SchoolSummary,
  StatementMapping,
  StudentDetail,
  StudentList,
  TransferDetail,
  TransferList,
} from '@feewise/shared';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { abilitiesFor, roleInSchool } from './permissions';

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

async function apiGet<T>(path: string): Promise<T> {
  return apiFetch<T>(path, { headers: { Accept: 'application/json' } });
}

async function apiSend<T>(path: string, body: unknown): Promise<T> {
  const isForm = body instanceof FormData;
  return apiFetch<T>(path, {
    method: 'POST',
    headers: isForm
      ? { Accept: 'application/json' }
      : { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: isForm ? body : JSON.stringify(body),
  });
}

async function apiFetch<T>(path: string, init: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`/api${path}`, init);
  } catch {
    throw new ApiError(0, "We couldn't reach Feewise. Check your connection and try again.");
  }
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { message?: unknown } | null;
    const message =
      typeof body?.message === 'string' ? body.message : 'Something went wrong. Please try again.';
    throw new ApiError(response.status, message);
  }
  if (response.status === 204) return null as T;
  return (await response.json()) as T;
}

const school = (slug: string) => `/schools/${encodeURIComponent(slug)}`;

export const useSchools = () =>
  useQuery({ queryKey: ['schools'], queryFn: () => apiGet<SchoolSummary[]>('/schools') });

export const useOverview = (slug: string) =>
  useQuery({
    queryKey: ['overview', slug],
    queryFn: () => apiGet<SchoolOverview>(`${school(slug)}/overview`),
  });

export const useFeeSchedule = (slug: string) =>
  useQuery({
    queryKey: ['fees', slug],
    queryFn: () => apiGet<FeeSchedule>(`${school(slug)}/fees`),
  });

export type StudentFilters = { search: string; classCode: string; page: number };

export const useStudents = (slug: string, filters: StudentFilters) =>
  useQuery({
    queryKey: ['students', slug, filters],
    queryFn: () => {
      const params = new URLSearchParams({ page: String(filters.page), pageSize: '50' });
      if (filters.search) params.set('search', filters.search);
      if (filters.classCode) params.set('class', filters.classCode);
      return apiGet<StudentList>(`${school(slug)}/students?${params.toString()}`);
    },
    placeholderData: keepPreviousData,
  });

// ─── Statements ───

const statements = (slug: string) => `${school(slug)}/statements`;

export const useImports = (slug: string) =>
  useQuery({
    queryKey: ['imports', slug],
    queryFn: () => apiGet<ImportSummary[]>(statements(slug)),
  });

export const useImportDetail = (slug: string, importId: string) =>
  useQuery({
    queryKey: ['import', slug, importId],
    queryFn: () => apiGet<ImportDetail>(`${statements(slug)}/${encodeURIComponent(importId)}`),
    staleTime: Infinity,
  });

const RUNNING = new Set(['QUEUED', 'PROCESSING']);

/** Polls while the import runs. Uses the status endpoint, which holds no personal data and isn't audited. */
export const useImportStatus = (slug: string, importId: string) =>
  useQuery({
    queryKey: ['import-status', slug, importId],
    queryFn: () =>
      apiGet<ImportSummary>(`${statements(slug)}/${encodeURIComponent(importId)}/status`),
    refetchInterval: (query) =>
      query.state.data && RUNNING.has(query.state.data.status) ? 1500 : false,
  });

export const useImportPreview = (
  slug: string,
  importId: string,
  mapping: StatementMapping | null,
) =>
  useQuery({
    queryKey: ['import-preview', slug, importId, mapping],
    queryFn: () =>
      apiSend<ImportPreview>(`${statements(slug)}/${encodeURIComponent(importId)}/preview`, {
        mapping,
      }),
    enabled: mapping !== null,
    placeholderData: keepPreviousData,
    staleTime: Infinity,
  });

export function useUploadStatement(slug: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (file: File) => {
      const form = new FormData();
      form.append('file', file);
      return apiSend<ImportDetail>(statements(slug), form);
    },
    onSuccess: (detail) => {
      client.setQueryData(['import', slug, detail.id], detail);
      void client.invalidateQueries({ queryKey: ['imports', slug] });
    },
  });
}

export function useConfirmImport(slug: string, importId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: ConfirmStatementImport) =>
      apiSend<ImportSummary>(`${statements(slug)}/${encodeURIComponent(importId)}/confirm`, input),
    onSuccess: (summary) => {
      client.setQueryData(['import-status', slug, importId], summary);
      void client.invalidateQueries({ queryKey: ['imports', slug] });
    },
  });
}

export type TransferFilters = {
  importId: string;
  status: 'ALL' | 'TO_CONFIRM' | 'MATCHED';
  page: number;
};

export const useTransfers = (slug: string, filters: TransferFilters) =>
  useQuery({
    queryKey: ['transfers', slug, filters],
    queryFn: () => {
      const params = new URLSearchParams({
        page: String(filters.page),
        pageSize: '50',
        status: filters.status,
      });
      if (filters.importId) params.set('importId', filters.importId);
      return apiGet<TransferList>(`${school(slug)}/transfers?${params.toString()}`);
    },
    placeholderData: keepPreviousData,
  });

export const useTransfer = (slug: string, transferId: string) =>
  useQuery({
    queryKey: ['transfer', slug, transferId],
    queryFn: () =>
      apiGet<TransferDetail>(`${school(slug)}/transfers/${encodeURIComponent(transferId)}`),
  });

/** Polls while a matching run is in progress, then refreshes everything that shows payments. */
export function useMatchRuns(slug: string) {
  const client = useQueryClient();
  return useQuery({
    queryKey: ['match-runs', slug],
    queryFn: async () => {
      const runs = await apiGet<MatchRunSummary[]>(`${school(slug)}/matching/runs`);
      if (runs[0]?.status === 'DONE') {
        void client.invalidateQueries({ queryKey: ['transfers', slug] });
        void client.invalidateQueries({ queryKey: ['overview', slug] });
      }
      return runs;
    },
    refetchInterval: (query) => (query.state.data?.[0]?.status === 'RUNNING' ? 2000 : false),
  });
}

export function useRunMatching(slug: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: () =>
      apiSend<{ queued: boolean }>(`${school(slug)}/matching/run`, { fromScratch: false }),
    onSuccess: () => {
      // The run starts in the background; poll for it shortly.
      setTimeout(() => void client.invalidateQueries({ queryKey: ['match-runs', slug] }), 1500);
    },
  });
}

export function useRecordManualPayment(slug: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: RecordPayment) =>
      apiSend<RecordedPayment>(`${school(slug)}/manual-payments`, input),
    onSuccess: () => refreshAfterDecision(client, slug),
  });
}

// ─── Review (transfers to confirm) ───

/** After a decision, hand-recorded payment or undo, payments, balances and counts are out of date. */
function refreshAfterDecision(client: ReturnType<typeof useQueryClient>, slug: string) {
  for (const key of [
    'transfers',
    'transfer',
    'overview',
    'students',
    'student',
    'match-runs',
    'debtors',
    'reminders',
  ]) {
    void client.invalidateQueries({ queryKey: [key, slug] });
  }
}

export function useDecide(slug: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ transferId, decision }: { transferId: string; decision: ReviewDecision }) =>
      apiSend<DecisionResult>(
        `${school(slug)}/transfers/${encodeURIComponent(transferId)}/decision`,
        decision,
      ),
    onSuccess: () => refreshAfterDecision(client, slug),
  });
}

export function useReopen(slug: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (transferId: string) =>
      apiSend<{ transferId: string }>(
        `${school(slug)}/transfers/${encodeURIComponent(transferId)}/reopen`,
        {},
      ),
    onSuccess: () => refreshAfterDecision(client, slug),
  });
}

export const useStudent = (slug: string, studentId: string) =>
  useQuery({
    queryKey: ['student', slug, studentId],
    queryFn: () =>
      apiGet<StudentDetail>(`${school(slug)}/students/${encodeURIComponent(studentId)}`),
  });

// ─── Who still owes, reminders and reports ───

export const useDebtors = (slug: string) =>
  useQuery({
    queryKey: ['debtors', slug],
    queryFn: () => apiGet<DebtorList>(`${school(slug)}/debtors`),
  });

export const useReminders = (slug: string) =>
  useQuery({
    queryKey: ['reminders', slug],
    queryFn: () => apiGet<Reminder[]>(`${school(slug)}/reminders`),
  });

const reports = (slug: string) => `${school(slug)}/reports`;
const GENERATING = new Set(['QUEUED', 'GENERATING']);

/** Polls while a report is being drawn. The list holds no personal data, so polling it isn't audited. */
export const useReports = (slug: string) =>
  useQuery({
    queryKey: ['reports', slug],
    queryFn: () => apiGet<ReportListItem[]>(reports(slug)),
    refetchInterval: (query) =>
      query.state.data?.some((r) => GENERATING.has(r.status)) ? 2500 : false,
  });

export const useReport = (slug: string, reportId: string) =>
  useQuery({
    queryKey: ['report', slug, reportId],
    queryFn: () => apiGet<ReportDetail>(`${reports(slug)}/${encodeURIComponent(reportId)}`),
    staleTime: Infinity,
  });

export function useRequestReport(slug: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: GenerateReport) => apiSend<ReportListItem>(reports(slug), input),
    onSuccess: () => void client.invalidateQueries({ queryKey: ['reports', slug] }),
  });
}

/** Plain links, so the browser downloads the file itself; each download is audited by the API. */
export const reportFileUrl = (slug: string, reportId: string, kind: 'pdf' | 'xlsx') =>
  `/api${reports(slug)}/${encodeURIComponent(reportId)}/${kind}`;

// ─── Signing in, people, audit log, delete everything ───

export const useMe = () =>
  useQuery({
    queryKey: ['me'],
    queryFn: () => apiGet<Me>('/auth/me'),
    staleTime: 5 * 60_000,
    retry: false,
  });

/** The signed-in person's role in this school, and what that lets them do. */
export function useAbilities(slug: string) {
  const me = useMe();
  const role = roleInSchool(me.data, slug);
  return { role, can: abilitiesFor(role), me: me.data };
}

export function useLogin() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: LoginInput) => apiSend<Me>('/auth/login', input),
    onSuccess: (me) => {
      client.clear();
      client.setQueryData(['me'], me);
    },
  });
}

export function useLogout() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: () => apiSend<null>('/auth/logout', {}),
    // Forget everything this person saw, so the next person on this device starts clean.
    onSettled: () => client.clear(),
  });
}

export const useInvitePreview = (token: string) =>
  useQuery({
    queryKey: ['invite', token],
    queryFn: () => apiGet<InvitePreview>(`/auth/invites/${encodeURIComponent(token)}`),
    retry: false,
  });

export function useAcceptInvite(token: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: AcceptInvite) =>
      apiSend<Me>(`/auth/invites/${encodeURIComponent(token)}/accept`, input),
    onSuccess: (me) => {
      client.clear();
      client.setQueryData(['me'], me);
    },
  });
}

export const usePeople = (slug: string) =>
  useQuery({ queryKey: ['people', slug], queryFn: () => apiGet<People>(`${school(slug)}/people`) });

export function usePeopleAction<TInput, TResult>(
  slug: string,
  send: (input: TInput) => Promise<TResult>,
) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: send,
    onSuccess: () => void client.invalidateQueries({ queryKey: ['people', slug] }),
  });
}

export const useInvitePerson = (slug: string) =>
  usePeopleAction(slug, (input: CreateInvite) =>
    apiSend<CreatedInvite>(`${school(slug)}/people/invites`, input),
  );
export const useRevokeInvite = (slug: string) =>
  usePeopleAction(slug, (inviteId: string) =>
    apiSend<null>(`${school(slug)}/people/invites/${encodeURIComponent(inviteId)}/revoke`, {}),
  );
export const useRemovePerson = (slug: string) =>
  usePeopleAction(slug, (userId: string) =>
    apiSend<null>(`${school(slug)}/people/${encodeURIComponent(userId)}/remove`, {}),
  );

export const useAuditLog = (slug: string, page: number, action: string, byOperator = false) =>
  useQuery({
    queryKey: ['audit', slug, page, action, byOperator],
    queryFn: () => {
      const params = new URLSearchParams({ page: String(page), pageSize: '50' });
      if (action) params.set('action', action);
      if (byOperator) params.set('by', 'operator');
      return apiGet<AuditPage>(`${school(slug)}/audit?${params.toString()}`);
    },
    placeholderData: keepPreviousData,
  });

export const useDeleteRequest = (slug: string) =>
  useQuery({
    queryKey: ['delete-request', slug],
    queryFn: () => apiGet<DeleteRequest>(`${school(slug)}/delete-request`),
  });

export function useDeleteAction(
  slug: string,
  path: 'delete-request' | 'delete-request/cancel' | 'delete',
) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: ConfirmSchoolName | Record<string, never>) =>
      apiSend<DeleteRequest | { queued: true }>(`${school(slug)}/${path}`, input),
    onSuccess: () => void client.invalidateQueries({ queryKey: ['delete-request', slug] }),
  });
}

// ─── Onboarding: new schools, student lists, passwords ───

export function useCreateSchool() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateSchool) => apiSend<CreatedSchool>('/platform/schools', input),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: ['me'] });
      void client.invalidateQueries({ queryKey: ['schools'] });
    },
  });
}

export const useChangePassword = () =>
  useMutation({ mutationFn: (input: ChangePassword) => apiSend<null>('/auth/password', input) });

const rosterImports = (slug: string) => `${school(slug)}/roster-imports`;

export const useRosterImports = (slug: string) =>
  useQuery({
    queryKey: ['roster-imports', slug],
    queryFn: () => apiGet<RosterImportSummary[]>(rosterImports(slug)),
  });

export const useRosterImportDetail = (slug: string, importId: string) =>
  useQuery({
    queryKey: ['roster-import', slug, importId],
    queryFn: () =>
      apiGet<RosterImportDetail>(`${rosterImports(slug)}/${encodeURIComponent(importId)}`),
    staleTime: Infinity,
  });

/** Polls while the list is being imported, then refreshes everything that shows students. */
export function useRosterImportStatus(slug: string, importId: string) {
  const client = useQueryClient();
  return useQuery({
    queryKey: ['roster-import-status', slug, importId],
    queryFn: async () => {
      const summary = await apiGet<RosterImportSummary>(
        `${rosterImports(slug)}/${encodeURIComponent(importId)}/status`,
      );
      if (summary.status === 'DONE') {
        for (const key of ['students', 'overview', 'fees', 'debtors', 'roster-imports'])
          void client.invalidateQueries({ queryKey: [key, slug] });
      }
      return summary;
    },
    refetchInterval: (query) =>
      query.state.data && RUNNING.has(query.state.data.status) ? 1500 : false,
  });
}

export const useRosterPreview = (
  slug: string,
  importId: string,
  mapping: RosterMapping | null,
  groupByPhone: boolean,
) =>
  useQuery({
    queryKey: ['roster-preview', slug, importId, mapping, groupByPhone],
    queryFn: () =>
      apiSend<RosterPreview>(`${rosterImports(slug)}/${encodeURIComponent(importId)}/preview`, {
        mapping,
        groupByPhone,
      }),
    enabled: mapping !== null,
    placeholderData: keepPreviousData,
    staleTime: Infinity,
  });

export function useUploadRoster(slug: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (file: File) => {
      const form = new FormData();
      form.append('file', file);
      return apiSend<RosterImportDetail>(rosterImports(slug), form);
    },
    onSuccess: (detail) => {
      client.setQueryData(['roster-import', slug, detail.id], detail);
      void client.invalidateQueries({ queryKey: ['roster-imports', slug] });
    },
  });
}

export function useConfirmRoster(slug: string, importId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: ConfirmRosterImport) =>
      apiSend<RosterImportSummary>(
        `${rosterImports(slug)}/${encodeURIComponent(importId)}/confirm`,
        input,
      ),
    onSuccess: (summary) => client.setQueryData(['roster-import-status', slug, importId], summary),
  });
}

// ─── Operators' access to a school (PLAN.md §9) ───

export const useApproveOperator = (slug: string) =>
  usePeopleAction(slug, ({ userId, days }: { userId: string; days: ApproveOperator['days'] }) =>
    apiSend<null>(`${school(slug)}/people/operators/${encodeURIComponent(userId)}/approve`, {
      days,
    }),
  );
export const useEndOperatorAccess = (slug: string) =>
  usePeopleAction(slug, ({ userId, how }: { userId: string; how: 'decline' | 'remove' }) =>
    apiSend<null>(`${school(slug)}/people/operators/${encodeURIComponent(userId)}/${how}`, {}),
  );

/** An operator asks a school for access again. */
export function useRequestAccess() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (slug: string) =>
      apiSend<null>(`/platform/schools/${encodeURIComponent(slug)}/access-request`, {}),
    onSuccess: () => void client.invalidateQueries({ queryKey: ['me'] }),
  });
}

// ─── Running the school year ───

const setupPath = (slug: string) => `${school(slug)}/setup`;

export const useSchoolSetup = (slug: string) =>
  useQuery({ queryKey: ['setup', slug], queryFn: () => apiGet<SchoolSetup>(setupPath(slug)) });

/** After any setup change, everything that shows fees, classes or balances is out of date. */
function refreshAfterSetup(client: ReturnType<typeof useQueryClient>, slug: string) {
  for (const key of ['setup', 'fees', 'overview', 'students', 'student', 'debtors', 'transfers']) {
    void client.invalidateQueries({ queryKey: [key, slug] });
  }
  void client.invalidateQueries({ queryKey: ['me'] });
}

/** Any setup change: `path` is relative to /setup, e.g. "classes" or "classes/<id>/remove". */
export function useSetupChange(slug: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ path, body }: { path: string; body?: unknown }) =>
      apiSend<null>(`${setupPath(slug)}/${path}`, body ?? {}),
    onSuccess: () => refreshAfterSetup(client, slug),
  });
}

export const usePreviewNextTerm = (slug: string) =>
  useMutation({
    mutationFn: (input: NextTermInput) =>
      apiSend<NextTermPreview>(`${setupPath(slug)}/next-term/preview`, input),
  });

export function useStartNextTerm(slug: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: NextTermInput) =>
      apiSend<{ label: string }>(`${setupPath(slug)}/next-term`, input),
    onSuccess: () => client.invalidateQueries(),
  });
}

export function useStudentChange(slug: string, studentId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({
      action,
      classId,
    }: {
      action: 'move' | 'withdraw' | 'reinstate';
      classId?: string;
    }) =>
      apiSend<null>(
        `${school(slug)}/students/${encodeURIComponent(studentId)}/${action}`,
        action === 'move' ? { classId } : {},
      ),
    onSuccess: () => refreshAfterSetup(client, slug),
  });
}

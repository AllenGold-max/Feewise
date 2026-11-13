// Job payloads carry IDs only, never personal data (CLAUDE.md).
export const QUEUES = {
  importStatement: 'import-statement',
  importRoster: 'import-roster',
  matchTerm: 'match-term',
  generateReport: 'generate-report',
  purgeSchool: 'purge-school',
  retention: 'retention',
} as const;

export type QueueName = (typeof QUEUES)[keyof typeof QUEUES];

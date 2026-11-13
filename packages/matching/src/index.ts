// The reconciliation engine (PLAN.md §6). Pure: no I/O, no clock, no randomness.

export { ENGINE_VERSION, reconcile } from './reconcile';
export { confidenceWord, listNames, reasonText, whatToCheck, type NameLookup } from './explain';
export { DEFAULT_NON_FEE_WORDS } from './settings';
export * from './normalise/sender';
export { parentOfPhrases } from './normalise/parent-of';
export { nameTokens } from './names/match';
export type * from './types';

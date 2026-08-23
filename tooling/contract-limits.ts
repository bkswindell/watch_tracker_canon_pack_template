/**
 * Conservative hostile-input budgets shared by authoring, release verification,
 * and the future Core importer. Byte limits are measured on stored bytes.
 */
export const CONTRACT_LIMITS = Object.freeze({
  authoring: Object.freeze({
    fileCount: 1_024,
    collectionRecords: 10_000,
    totalRecords: 1_000,
    perFileBytes: 512 * 1_024,
    totalBytes: 8 * 1_024 * 1_024,
  }),
  release: Object.freeze({
    fileCount: 64,
    perFileBytes: 2 * 1_024 * 1_024,
    totalBytes: 16 * 1_024 * 1_024,
  }),
  jsonMemberElementCount: 100_000,
  jsonContainerEntries: 10_000,
  stringCodeUnits: 65_536,
  nestingDepth: 128,
  graphNodes: 4_096,
  graphEdges: 16_384,
} as const);

export type FileBudget = Readonly<{
  fileCount: number;
  perFileBytes: number;
  totalBytes: number;
}>;

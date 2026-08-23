import { validatePackDocument } from './pack-validator.js';
import { compareCodeUnits } from './deterministic-order.js';
import type { ValidationIssue } from './types.js';

export interface ReleasePayloads {
  manifest: unknown;
  compatibility: unknown;
  pack: unknown;
  sources: unknown;
  containers: unknown;
  watchableTypes: unknown;
  watchables: unknown;
  memberships: unknown;
  relationships: unknown;
}

function record(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

function validateRecordOrder(
  value: unknown,
  collection: string,
  issues: ValidationIssue[],
): void {
  if (!Array.isArray(value)) return;
  const ids = value.map((entry) => record(entry)?.id);
  if (!ids.every((id) => typeof id === 'string')) return;
  if (JSON.stringify(ids) !== JSON.stringify([...ids].sort(compareCodeUnits))) {
    issues.push({
      code: 'release-payload.record-order',
      path: `/data/${collection}.json`,
      message: 'Compiled records must be sorted by immutable ID',
    });
  }
}

function stripEntityUrns(
  value: unknown,
  packId: unknown,
  collection: string,
  issues: ValidationIssue[],
): unknown {
  if (!Array.isArray(value)) return value;
  return value.map((entry, index) => {
    const entity = record(entry);
    if (!entity) return entry;
    const expected =
      typeof packId === 'string' && typeof entity.id === 'string'
        ? `urn:watch-tracker:canon-pack:${packId}:entity:${entity.id}`
        : undefined;
    if (entity.canonicalUrn !== expected) {
      issues.push({
        code: 'release-payload.canonical-urn',
        path: `/data/${collection}/${index}/canonicalUrn`,
        message: 'Generated entity URN does not match Pack and entity identities',
      });
    }
    const { canonicalUrn: _canonicalUrn, ...authoringRecord } = entity;
    return authoringRecord;
  });
}

function compareManifest(
  manifest: Record<string, unknown> | undefined,
  pack: Record<string, unknown> | undefined,
  compatibility: Record<string, unknown> | undefined,
  issues: ValidationIssue[],
): void {
  if (!manifest || !pack || !compatibility) return;
  const comparisons: Array<[unknown, unknown, string]> = [
    [manifest.packId, pack.id, 'packId'],
    [manifest.packSlug, pack.slug, 'packSlug'],
    [manifest.packTitle, pack.title, 'packTitle'],
    [manifest.packVersion, pack.version, 'packVersion'],
    [compatibility.coreSchema, record(pack.compatibility)?.coreSchema, 'coreSchema'],
  ];
  for (const [actual, expected, field] of comparisons) {
    if (actual !== expected) {
      issues.push({
        code: 'release-payload.manifest-mismatch',
        path: field === 'coreSchema' ? '/compatibility.json/coreSchema' : `/manifest.json/${field}`,
        message: `${field} does not match data/pack.json`,
      });
    }
  }
}

export async function validateReleasePayloads(
  payloads: ReleasePayloads,
): Promise<ValidationIssue[]> {
  const issues: ValidationIssue[] = [];
  const manifest = record(payloads.manifest);
  const compatibility = record(payloads.compatibility);
  const pack = record(payloads.pack);
  for (const [collection, value] of [
    ['sources', payloads.sources],
    ['containers', payloads.containers],
    ['watchable-types', payloads.watchableTypes],
    ['watchables', payloads.watchables],
    ['memberships', payloads.memberships],
    ['relationships', payloads.relationships],
  ] as const) {
    validateRecordOrder(value, collection, issues);
  }
  compareManifest(manifest, pack, compatibility, issues);

  const document = {
    contractVersion: compatibility?.authoringContract,
    pack: payloads.pack,
    sources: payloads.sources,
    containers: stripEntityUrns(
      payloads.containers,
      pack?.id,
      'containers.json',
      issues,
    ),
    watchableTypes: stripEntityUrns(
      payloads.watchableTypes,
      pack?.id,
      'watchable-types.json',
      issues,
    ),
    watchables: stripEntityUrns(
      payloads.watchables,
      pack?.id,
      'watchables.json',
      issues,
    ),
    memberships: payloads.memberships,
    relationships: payloads.relationships,
  };

  const validation = await validatePackDocument(document);
  if (!validation.ok) {
    issues.push(
      ...validation.issues.map((validationIssue) => ({
        ...validationIssue,
        code: `release-payload.${validationIssue.code}`,
      })),
    );
  }
  return issues;
}

import type {
  AuthoringPack,
  Provenance,
  ValidationIssue,
} from './types.js';
import { CONTRACT_LIMITS } from './contract-limits.js';

interface IdentifiedRecord {
  id: string;
  slug?: string;
}

const BUILT_IN_WATCHABLE_TYPES = ['movie', 'episode', 'special', 'short'] as const;
const SEMVER_PATTERN = /^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)(?:-((?:0|[1-9][0-9]*|[0-9]*[A-Za-z-][0-9A-Za-z-]*)(?:\.(?:0|[1-9][0-9]*|[0-9]*[A-Za-z-][0-9A-Za-z-]*))*))?(?:\+([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?$/;
const CORE_VERSION = '(?:0|[1-9][0-9]*)\\.(?:0|[1-9][0-9]*)\\.(?:0|[1-9][0-9]*)';
const CORE_RANGE_PATTERN = new RegExp(`^>=(${CORE_VERSION}) <(${CORE_VERSION})$`);

function addIssue(
  issues: ValidationIssue[],
  code: string,
  path: string,
  message: string,
): void {
  issues.push({ code, path, message });
}

function validatePackMetadata(pack: AuthoringPack, issues: ValidationIssue[]): void {
  if (!SEMVER_PATTERN.test(pack.pack.version)) {
    addIssue(issues, 'pack.invalid-version', '/pack/version', 'Pack version must be valid SemVer 2.0.0');
  }
  const range = CORE_RANGE_PATTERN.exec(pack.pack.compatibility.coreSchema);
  if (!range) {
    addIssue(
      issues,
      'pack.invalid-core-range',
      '/pack/compatibility/coreSchema',
      'Core schema range must use the form >=x.y.z <x.y.z',
    );
    return;
  }
  const lower = range[1]!.split('.').map(Number);
  const upper = range[2]!.split('.').map(Number);
  const ordered = lower.some((value, index) => {
    const upperValue = upper[index]!;
    return value < upperValue && lower.slice(0, index).every((part, partIndex) => part === upper[partIndex]);
  });
  if (!ordered) {
    addIssue(
      issues,
      'pack.invalid-core-range',
      '/pack/compatibility/coreSchema',
      'Core schema range upper bound must be greater than its lower bound',
    );
  }
}

function validateIdentities(pack: AuthoringPack, issues: ValidationIssue[]): void {
  const groups: Array<[string, IdentifiedRecord[]]> = [
    ['pack', [pack.pack]],
    ['sources', pack.sources],
    ['containers', pack.containers],
    ['watchableTypes', pack.watchableTypes],
    ['watchables', pack.watchables],
    ['memberships', pack.memberships],
    ['relationships', pack.relationships],
  ];
  const ids = new Map<string, string>();
  const entitySlugs = new Map<string, string>();
  const sourceSlugs = new Map<string, string>();

  for (const [group, records] of groups) {
    records.forEach((record, index) => {
      const recordPath = `/${group}/${index}`;
      const previousId = ids.get(record.id);
      if (previousId) {
        addIssue(
          issues,
          'identity.duplicate-id',
          `${recordPath}/id`,
          `ID ${record.id} is already used at ${previousId}`,
        );
      } else {
        ids.set(record.id, `${recordPath}/id`);
      }

      if (record.slug && group === 'sources') {
        const previousSlug = sourceSlugs.get(record.slug);
        if (previousSlug) {
          addIssue(
            issues,
            'identity.duplicate-source-slug',
            `${recordPath}/slug`,
            `Source slug ${record.slug} is already used at ${previousSlug}`,
          );
        } else {
          sourceSlugs.set(record.slug, `${recordPath}/slug`);
        }
      }

      if (record.slug && (group === 'containers' || group === 'watchables')) {
        const previousSlug = entitySlugs.get(record.slug);
        if (previousSlug) {
          addIssue(
            issues,
            'identity.duplicate-slug',
            `${recordPath}/slug`,
            `Entity slug ${record.slug} is already used at ${previousSlug}`,
          );
        } else {
          entitySlugs.set(record.slug, `${recordPath}/slug`);
        }
      }
    });
  }
}

function provenanceEntries(pack: AuthoringPack): Array<[string, Provenance[]]> {
  const entries: Array<[string, Provenance[]]> = [];
  pack.containers.forEach((record, index) => {
    entries.push([`/containers/${index}/provenance`, record.provenance]);
  });
  pack.watchableTypes.forEach((record, index) => {
    entries.push([`/watchableTypes/${index}/provenance`, record.provenance]);
  });
  pack.watchables.forEach((record, index) => {
    entries.push([`/watchables/${index}/provenance`, record.provenance]);
    entries.push([
      `/watchables/${index}/firstPublicRelease/provenance`,
      record.firstPublicRelease.provenance,
    ]);
    record.externalIdentifiers?.forEach((identifier, identifierIndex) => {
      entries.push([
        `/watchables/${index}/externalIdentifiers/${identifierIndex}/provenance`,
        identifier.provenance,
      ]);
    });
  });
  pack.memberships.forEach((record, index) => {
    entries.push([`/memberships/${index}/provenance`, record.provenance]);
  });
  pack.relationships.forEach((record, index) => {
    entries.push([`/relationships/${index}/provenance`, record.provenance]);
  });
  return entries;
}

function validateProvenance(pack: AuthoringPack, issues: ValidationIssue[]): void {
  const sourceIds = new Set(pack.sources.map((source) => source.id));
  for (const [basePath, entries] of provenanceEntries(pack)) {
    entries.forEach((entry, index) => {
      if (!sourceIds.has(entry.sourceId)) {
        addIssue(
          issues,
          'provenance.missing-source',
          `${basePath}/${index}/sourceId`,
          `Provenance source ${entry.sourceId} does not exist`,
        );
      }
      if (entry.method === 'inferred' && !entry.note) {
        addIssue(
          issues,
          'provenance.inference-note-required',
          `${basePath}/${index}/note`,
          'Inferred claims require a note explaining the inference',
        );
      }
    });
  }
}

function validateWatchableTypes(pack: AuthoringPack, issues: ValidationIssue[]): void {
  const typesById = new Set(pack.watchableTypes.map((record) => record.id));
  const codes = new Map<string, string>();
  pack.watchableTypes.forEach((record, index) => {
    const previous = codes.get(record.code);
    if (previous) {
      addIssue(
        issues,
        'watchable-type.duplicate-code',
        `/watchableTypes/${index}/code`,
        `Watchable Type code ${record.code} is already used at ${previous}`,
      );
    } else {
      codes.set(record.code, `/watchableTypes/${index}/code`);
    }
  });
  for (const code of BUILT_IN_WATCHABLE_TYPES) {
    if (!codes.has(code)) {
      addIssue(
        issues,
        'watchable-type.missing-built-in',
        '/watchableTypes',
        `Required built-in Watchable Type ${code} is missing`,
      );
    }
  }
  pack.watchables.forEach((record, index) => {
    if (!typesById.has(record.watchableTypeId)) {
      addIssue(
        issues,
        'watchable-type.missing-reference',
        `/watchables/${index}/watchableTypeId`,
        `Watchable Type ${record.watchableTypeId} does not exist`,
      );
    }
  });
}

function validateMemberships(pack: AuthoringPack, issues: ValidationIssue[]): void {
  const watchables = new Map(pack.watchables.map((record) => [record.id, record]));
  const containers = new Map(pack.containers.map((record) => [record.id, record]));
  const allowedMembers = new Set([
    ...watchables.keys(),
    ...pack.containers.filter((record) => record.kind === 'season').map((record) => record.id),
  ]);
  const primaryRoles = new Set<string>();

  pack.memberships.forEach((membership, index) => {
    const basePath = `/memberships/${index}`;
    const container = containers.get(membership.containerId);
    if (!allowedMembers.has(membership.memberId)) {
      const isProhibitedContainer = containers.has(membership.memberId);
      addIssue(
        issues,
        isProhibitedContainer ? 'membership.invalid-member-kind' : 'membership.missing-member',
        `${basePath}/memberId`,
        isProhibitedContainer
          ? 'A membership member must be a Watchable or Season, never a Series'
          : `Membership member ${membership.memberId} does not exist`,
      );
    }
    if (!container) {
      addIssue(
        issues,
        'membership.missing-container',
        `${basePath}/containerId`,
        `Membership container ${membership.containerId} does not exist`,
      );
      return;
    }

    const expectsSeason = membership.role === 'primary-season';
    if ((expectsSeason && container.kind !== 'season') || (!expectsSeason && container.kind !== 'series')) {
      addIssue(
        issues,
        'membership.role-container-mismatch',
        `${basePath}/role`,
        `${membership.role} cannot target a ${container.kind} container`,
      );
    }

    if (membership.role.startsWith('primary-')) {
      const key = `${membership.memberId}:${membership.role}`;
      if (primaryRoles.has(key)) {
        addIssue(
          issues,
          'membership.duplicate-primary',
          `${basePath}/role`,
          `Member ${membership.memberId} has more than one ${membership.role} placement`,
        );
      }
      primaryRoles.add(key);
    }
  });
}

type GraphResult = 'acyclic' | 'cycle' | 'node-limit' | 'edge-limit';

function analyzeDependencyGraph(pack: AuthoringPack): GraphResult {
  if (pack.relationships.length > CONTRACT_LIMITS.graphEdges) return 'edge-limit';
  const graphNodes = new Set<string>();
  for (const relationship of pack.relationships) {
    graphNodes.add(relationship.prerequisiteId);
    graphNodes.add(relationship.watchableId);
    if (graphNodes.size > CONTRACT_LIMITS.graphNodes) return 'node-limit';
  }

  const adjacency = new Map<string, string[]>();
  const indegree = new Map<string, number>();
  for (const relationship of pack.relationships) {
    if (relationship.type !== 'required' && relationship.type !== 'sequence') continue;
    if (!indegree.has(relationship.prerequisiteId)) indegree.set(relationship.prerequisiteId, 0);
    indegree.set(relationship.watchableId, (indegree.get(relationship.watchableId) ?? 0) + 1);
    const targets = adjacency.get(relationship.prerequisiteId) ?? [];
    targets.push(relationship.watchableId);
    adjacency.set(relationship.prerequisiteId, targets);
  }

  const ready = [...indegree.entries()]
    .filter(([, count]) => count === 0)
    .map(([id]) => id);
  let visited = 0;
  for (let index = 0; index < ready.length; index += 1) {
    const id = ready[index]!;
    visited += 1;
    for (const target of adjacency.get(id) ?? []) {
      const remaining = indegree.get(target)! - 1;
      indegree.set(target, remaining);
      if (remaining === 0) ready.push(target);
    }
  }
  return visited === indegree.size ? 'acyclic' : 'cycle';
}

function validateRelationships(pack: AuthoringPack, issues: ValidationIssue[]): void {
  const watchableIds = new Set(pack.watchables.map((record) => record.id));
  const logicalRelationships = new Set<string>();

  pack.relationships.forEach((relationship, index) => {
    const basePath = `/relationships/${index}`;
    if (
      !watchableIds.has(relationship.prerequisiteId) ||
      !watchableIds.has(relationship.watchableId)
    ) {
      addIssue(
        issues,
        'relationship.missing-endpoint',
        basePath,
        'Both relationship endpoints must reference existing Watchables',
      );
    }
    if (relationship.prerequisiteId === relationship.watchableId) {
      addIssue(
        issues,
        'relationship.self-reference',
        basePath,
        'A relationship cannot point from a Watchable to itself',
      );
    }
    const key = `${relationship.type}:${relationship.prerequisiteId}:${relationship.watchableId}`;
    if (logicalRelationships.has(key)) {
      addIssue(
        issues,
        'relationship.duplicate',
        basePath,
        'Duplicate logical relationship',
      );
    }
    logicalRelationships.add(key);
  });

  const graph = analyzeDependencyGraph(pack);
  if (graph === 'node-limit') {
    addIssue(
      issues,
      'relationship.graph-node-limit',
      '/relationships',
      `Relationship graph exceeds the ${CONTRACT_LIMITS.graphNodes} node limit`,
    );
  } else if (graph === 'edge-limit') {
    addIssue(
      issues,
      'relationship.graph-edge-limit',
      '/relationships',
      `Relationship graph exceeds the ${CONTRACT_LIMITS.graphEdges} edge limit`,
    );
  } else if (graph === 'cycle') {
    addIssue(
      issues,
      'relationship.cycle',
      '/relationships',
      'Required and sequence relationships must form an acyclic graph',
    );
  }
}

function validateExternalIdentifiers(pack: AuthoringPack, issues: ValidationIssue[]): void {
  const identifiers = new Set<string>();
  pack.watchables.forEach((watchable, watchableIndex) => {
    watchable.externalIdentifiers?.forEach((identifier, identifierIndex) => {
      const key = `${identifier.namespace}:${identifier.value}`;
      if (identifiers.has(key)) {
        addIssue(
          issues,
          'identity.duplicate-external-identifier',
          `/watchables/${watchableIndex}/externalIdentifiers/${identifierIndex}`,
          `External identifier ${key} is already assigned`,
        );
      }
      identifiers.add(key);
    });
  });
}

export function validatePackSemantics(pack: AuthoringPack): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  validatePackMetadata(pack, issues);
  validateIdentities(pack, issues);
  validateProvenance(pack, issues);
  validateWatchableTypes(pack, issues);
  validateMemberships(pack, issues);
  validateRelationships(pack, issues);
  validateExternalIdentifiers(pack, issues);
  return issues;
}

export type UUIDv7 = string;

export interface Provenance {
  sourceId: UUIDv7;
  method: 'quoted' | 'summarized' | 'inferred' | 'calculated' | 'contributor-defined';
  note?: string;
}

export interface PackRecord {
  id: UUIDv7;
  slug: string;
  title: string;
  scope: string;
  version: string;
  license: { id: string; url: string };
  owner: {
    name: string;
    repository: string;
    maintainers: string[];
    copyrightContact: string;
    securityContact: string;
    governanceUrl: string;
    takedownPolicyUrl: string;
    provenancePolicyUrl: string;
  };
  sourcePolicy: {
    summary: string;
    expressiveContent: 'prohibited-by-default';
  };
  projectRelationship: {
    independentlyMaintained: true;
    endorsedByWatchTracker: false;
  };
  compatibility: { coreSchema: string };
}

export interface SourceRecord {
  id: UUIDv7;
  slug: string;
  title: string;
  sourceType: 'fictional-primary' | 'official' | 'open-dataset' | 'reference';
  citation: string;
  url: string;
  retrievedAt: string;
  license: { id: string; url: string };
}

export interface ContainerRecord {
  id: UUIDv7;
  kind: 'series' | 'season';
  slug: string;
  title: string;
  provenance: Provenance[];
}

export interface WatchableTypeRecord {
  id: UUIDv7;
  code: string;
  label: string;
  displayWeight: number;
  provenance: Provenance[];
}

export interface WatchableRecord {
  id: UUIDv7;
  watchableTypeId: UUIDv7;
  slug: string;
  title: string;
  summary: string;
  runtimeMinutes: number;
  firstPublicRelease: {
    date: string;
    precision: 'day';
    status: 'announced' | 'released';
    provenance: Provenance[];
  };
  externalIdentifiers?: Array<{
    namespace: string;
    value: string;
    provenance: Provenance[];
  }>;
  provenance: Provenance[];
}

export interface MembershipRecord {
  id: UUIDv7;
  memberId: UUIDv7;
  containerId: UUIDv7;
  role: 'primary-series' | 'primary-season' | 'secondary-series';
  position?: number;
  provenance: Provenance[];
}

export interface RelationshipRecord {
  id: UUIDv7;
  type: 'required' | 'recommended' | 'sequence' | 'optional-connection';
  prerequisiteId: UUIDv7;
  watchableId: UUIDv7;
  summary: string;
  provenance: Provenance[];
}

export interface AuthoringPack {
  contractVersion: '0.2.0';
  pack: PackRecord;
  sources: SourceRecord[];
  containers: ContainerRecord[];
  watchableTypes: WatchableTypeRecord[];
  watchables: WatchableRecord[];
  memberships: MembershipRecord[];
  relationships: RelationshipRecord[];
}

export interface ValidationIssue {
  code: string;
  path: string;
  message: string;
}

export type ValidationResult =
  | { ok: true; pack: AuthoringPack }
  | { ok: false; issues: ValidationIssue[] };

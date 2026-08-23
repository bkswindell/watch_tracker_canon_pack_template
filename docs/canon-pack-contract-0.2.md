# Canon Pack Contract 0.2 — Declarative Watchable Types

## Scope

Contract `0.2.0` replaces the fixed Watchable `kind` enum with Pack-owned Watchable Type records. Series and Season remain structural Container kinds and are not Watchable Types.

This is the first bounded M2 contract slice. Later M2 slices may add other accepted normalized Canon structures before the Template is tagged or released.

## Security limits and trust boundary

**TL;DR:** authoring input and materialized release directories are processed with fixed resource budgets, strict parsing, and regular-file checks. Exceeding any budget is an error, not a warning or a request to continue partially. The current verifier does **not** import or establish the safety of an archive: it validates a release directory that has already been materialized on disk.

The limits below are the exact values in `tooling/contract-limits.ts` (byte limits measure stored bytes):

| Scope | Limit | Exact value |
| --- | --- | ---: |
| Authoring tree | Files | 1,024 |
| Authoring tree | Bytes per file | 524,288 bytes (512 KiB) |
| Authoring tree | Total bytes | 8,388,608 bytes (8 MiB) |
| Authoring collection | Directory entries | 10,000 |
| Authoring tree | Total records | 1,000 |
| Release directory | Files | 64 |
| Release directory | Bytes per file | 2,097,152 bytes (2 MiB) |
| Release directory | Total bytes | 16,777,216 bytes (16 MiB) |
| Strict JSON or parsed YAML document | Object members and array elements, aggregate | 100,000 |
| Strict JSON or parsed YAML container | Object members or array elements | 10,000 |
| Parsed string | UTF-16 code units | 65,536 |
| Parsed document | Nesting depth | 128 |
| Relationship graph | Nodes | 4,096 |
| Relationship graph | Edges | 16,384 |

The authoring and release file limits count **all encountered directory entries**, including unsupported entries and directories, not only accepted regular files. These limits are deliberately fail-closed. Inputs that exceed a count, byte, string, depth, or graph budget are rejected before processing can continue into more expensive parsing or semantic traversal. The tooling does not truncate input, silently omit records, accept a partial graph, or treat a limit failure as a valid Pack. This makes resource use bounded and prevents ambiguous partial releases.

Descriptor reads reject a file before reading its payload when its initial descriptor size exceeds either the per-file limit or the remaining total-byte budget. They read no more than that initial size and do not issue an over-budget probe. The captured byte count must equal the initial size, and descriptor identity, type, mode, link count, size, and timestamps are checked again afterward; detectable growth, shrinkage, replacement, or metadata mutation is rejected rather than truncated and accepted. Filesystem timestamps and other metadata cannot reliably reveal every same-size, same-inode write, so the current directory reader does not claim race-free capture from a concurrently writable tree. Private, immutable staging is the future stronger trust boundary; callers must not treat metadata comparison alone as proof that writable input was unchanged during capture.

### Archive importing is outside the current verifier

`verifyRelease` accepts an **already-materialized release directory**. It checks that directory's bounded fixed file set, regular-file properties, canonical JSON, inventory, checksums, and release semantics. It must not be described as an archive-safety boundary, and successful verification makes no claim that an archive was safely expanded.

A future Core archive importer must enforce its own controls *before and during* extraction, separately from this verifier, including:

- compressed-byte limits and expansion-ratio limits;
- archive member-count limits;
- allowed member types and safe member names;
- rejection of duplicate members and duplicate normalized paths;
- rejection of links and special files; and
- extraction into private, immutable staging before the materialized directory is passed to verification.

Those archive controls are future Core importer requirements; they are not implemented or claimed by this Template's directory verifier.

## Authoring model

Each Pack declares `src/watchable-types/*.yaml` records with:

- immutable UUIDv7 `id`;
- unique slug-like `code`;
- non-empty `label`;
- non-negative integer `displayWeight`;
- source-backed `provenance`.

Every Pack must declare exactly one Type with each built-in code: `movie`, `episode`, `special`, and `short`. Additional codes are allowed. Lantern Vale declares `lantern-signal` and assigns **The Echo Line** to it, proving that Core does not require code changes for a custom Type.

Each Watchable now has a required `watchableTypeId`. The referenced Type must exist in the same Pack. Membership and relationship behavior depends on entity class, not Type code.

## Release model

The compiler emits ID-sorted `data/watchable-types.json`. Each Type receives the same generated canonical entity URN used by Containers and Watchables. Inventory and checksums cover the new file, and independent verification reconstructs and semantically validates the complete authoring document.

## Migration from 0.1.0

1. Set `canon-pack.config.yaml` contract version to `0.2.0`.
2. Add the four required built-in Type records with stable UUIDv7 identities.
3. Add any Pack-specific Types as ordinary records; do not encode their meaning in Core.
4. Replace every Watchable `kind` with the corresponding `watchableTypeId`.
5. Increment the Pack version and update its compatible Core schema range.
6. Rebuild and independently verify the release. The resulting fixed file set includes `data/watchable-types.json`.

Contract `0.1.0` source artifacts are not accepted by the `0.2.0` loader. Historical compiled artifacts remain immutable and are retained for auditability.

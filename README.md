# Watch Tracker Canon Pack Template

A starter repository for authoring, validating, and releasing source-governed Canon Packs for [Watch Tracker](https://github.com/bkswindell/watch_tracker).

## TL;DR

Canon Pack contract `0.2.0` is executable, and the editable example Pack is normalized at version `0.2.1`. This repository is itself a valid, completely fictional Pack named **Lantern Vale Stories**. Install dependencies, validate the editable YAML, build canonical JSON, and verify the release independently:

```bash
npm ci
npm run validate
npm run build
npm run verify-release -- examples/lantern-vale-0.2.1
npm test
```

Production Tracker instances consume only validated, versioned release artifacts. They do not import editable YAML, execute Pack code, or follow moving branches.

## What a Canon Pack is

A Canon Pack is an independently owned, versioned definition of one franchise or canon. Contract `0.2.0` describes declarative Watchable Types, Series, Seasons, Watchables, memberships, viewing relationships, release facts, external identifiers, and provenance without changing the franchise-independent Core Tracker. Movie, Episode, Special, and Short are built-in Type records; Packs may add custom Types without changing Core.

The contract deliberately implements one narrow importable seam. Watch Guides, custom presentation, aliases, merges, splits, tombstones, and richer date precision remain future contract work.

## Current implementation

- Closed JSON Schema for editable authoring records.
- UUIDv7 Pack, source, entity, membership, and relationship identities.
- Field-appropriate provenance references.
- Cross-record identity, membership, provenance, endpoint, and graph validation.
- Deterministic canonical JSON compilation.
- Acyclic SHA-256 inventory and checksum controls.
- Independent artifact verification that rejects changed, missing, unlisted, noncanonical, symlinked, or special files.
- Valid fake source, invalid overlay fixtures, and a committed importable fake release artifact.

See [Canon Pack contract 0.2](docs/canon-pack-contract-0.2.md) and the
[Generic DrawDB ERD](docs/erd/README.md).

## Pack ownership and licensing

The Template repository is licensed under the [Apache License 2.0](LICENSE). Its fake examples use the same license.

A Canon Pack created from this Template is an independent project. Its Pack Owner must choose and declare the Pack's own license, governance, provenance policy, security contact, and copyright contact. The Pack Owner—not Watch Tracker or this Template—controls the Pack and handles its contributions, releases, and content concerns.

For unofficial, community-maintained franchise Packs, **CC BY-NC-SA 4.0** is the recommended default for original Pack selection, arrangement, relationships, and editorial contributions when the owner wants noncommercial share-alike reuse. It does not grant rights in third-party franchise material, trademarks, or content the Pack Owner does not control. Pack owners may choose a different license, including one that permits commercial use.

See [Pack ownership and licensing](docs/pack-ownership-and-licensing.md).

## Authoring flow

1. Name the Pack Owner, scope, license, contacts, and source policy in `src/pack.yaml`.
2. Replace the fictional records under `src/` with reviewable Pack records.
3. Allocate immutable UUIDv7 identities; never derive them from titles, slugs, filenames, types, or external IDs.
4. Add explicit provenance to each governed claim.
5. Run `npm run validate` and review every failure.
6. Run `npm run build`; the compiler creates canonical JSON under `dist/<slug>-<version>/`.
7. Run `npm run verify-release -- <artifact-directory>` independently.
8. Publish only a reviewed, immutable, versioned artifact.

AI may assist with research and authoring, but cannot approve its own canon, identity, relationship, spoiler, provenance, rights, or release decisions. Technical validation is not legal certification.

## Repository structure

```text
canon-pack.config.yaml  Contract selection and editable source location
src/                    Editable fictional YAML Pack records
schemas/                Authoring and release-control JSON Schemas
tooling/                Reusable loader, validator, compiler, and verifier
scripts/                Thin command-line entry points
tests/                  Behavior tests and invalid overlay fixtures
examples/               Independently verifiable compiled fake artifact
docs/                   Contract, ownership, ERD, and repository guidance
```

See [Repository structure](docs/repository-structure.md).

## Stable identity

Every Pack and durable record uses an immutable UUIDv7. A globally unambiguous entity reference has this form:

```text
urn:watch-tracker:canon-pack:<pack-uuid>:entity:<entity-uuid>
```

The compiler generates entity URNs. Authors do not maintain them. Titles, slugs, filenames, array positions, entity types, and external provider identifiers never become Pack identity.

## Requirements

- Node.js 22 or later.
- npm lockfile installation with `npm ci`.
- Linux or a compatible host exposing `/proc/self/fd` or `/dev/fd` for descriptor-anchored, no-follow filesystem access. The canonical Docker/Linux environment satisfies this requirement.
- No runtime service or database is required for Pack authoring.

## Contributing

Before contributing, read [Contributing](CONTRIBUTING.md), [Governance](GOVERNANCE.md), [Code of Conduct](CODE_OF_CONDUCT.md), [Security Policy](SECURITY.md), and [Copyright Policy](COPYRIGHT_POLICY.md).

All commits must include a Developer Certificate of Origin sign-off.

## License

Licensed under the [Apache License 2.0](LICENSE).

# Watch Tracker Canon Pack Template

A starter repository for authoring, validating, and releasing source-governed Canon Packs for [Watch Tracker](https://github.com/bkswindell/watch_tracker).

## What a Canon Pack is

A Canon Pack is an independently owned, versioned definition of one franchise or canon. It can describe Movies, Episodes, Specials, Shorts, Series, Seasons, viewing prerequisites, Watch Guides, provenance, and presentation metadata without changing the franchise-independent Core Tracker.

A production Tracker instance consumes a compiled, validated, versioned release artifact. It does not import editable source files, execute Pack code, or follow a moving branch.

## Project status

This repository is in its foundation stage. The first implementation milestone will define Canon Pack contract `0.1`, add a small fake Pack, and implement deterministic validation and compilation. The fake example will demonstrate the format without using a real franchise or protected media.

The planned repository locations are documented now; executable schemas and commands will be added only as the contract is exercised.

## Pack ownership and licensing

The Template repository is licensed under the [Apache License 2.0](LICENSE). Its fake examples use the same license.

A Canon Pack created from this Template is an independent project. Its Pack Owner must choose and declare the Pack's own license, governance, provenance policy, security contact, and copyright contact. The Pack Owner—not Watch Tracker or this Template—controls the Pack and handles its contributions, releases, and content concerns.

For unofficial, community-maintained franchise Packs, **CC BY-NC-SA 4.0** is the recommended default for original Pack selection, arrangement, relationships, and editorial contributions when the owner wants noncommercial share-alike reuse. It does not grant rights in third-party franchise material, trademarks, or content the Pack Owner does not control. Pack owners may choose a different license, including one that permits commercial use.

See [Pack ownership and licensing](docs/pack-ownership-and-licensing.md).

## Planned authoring flow

1. Name the Pack Owner, scope, license, contacts, and source policy.
2. Research with source provenance and explicit uncertainty.
3. Allocate immutable UUIDv7 Pack and entity identities.
4. Author reviewable structured source records.
5. Validate schemas, identities, references, provenance, and graph rules.
6. Review conflicts and consequential editorial decisions.
7. Compile deterministic canonical JSON.
8. Publish only an approved, versioned release artifact.

AI may assist with research and authoring, but cannot approve its own canon, identity, relationship, spoiler, provenance, or release decisions.

## Planned structure

```text
docs/       Pack ownership, authoring, policy, and format guidance
schemas/    Versioned authoring and release contracts
src/        Editable Pack source records
examples/   Fake valid and invalid examples
```

See [Repository structure](docs/repository-structure.md). Directories contain explanatory READMEs until executable contract files are introduced.

## Stable identity

Every Pack and durable entity will use an immutable UUIDv7 allocated by the standard tooling. A globally unambiguous entity reference has this form:

```text
urn:watch-tracker:canon-pack:<pack-uuid>:entity:<entity-uuid>
```

Titles, slugs, filenames, array positions, entity types, and external provider identifiers never become Pack identity.

## Contributing

Before contributing to this Template, read:

- [Contributing](CONTRIBUTING.md)
- [Governance](GOVERNANCE.md)
- [Code of Conduct](CODE_OF_CONDUCT.md)
- [Security Policy](SECURITY.md)
- [Copyright Policy](COPYRIGHT_POLICY.md)

All commits must include a Developer Certificate of Origin sign-off.

## License

Licensed under the [Apache License 2.0](LICENSE).

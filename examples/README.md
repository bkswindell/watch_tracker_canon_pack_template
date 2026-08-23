# Examples

## TL;DR

`lantern-vale-0.2.1/` is the current compiled, independently verifiable release of the fictional Pack authored in the repository root. `lantern-vale-0.1.0/` and `lantern-vale-0.2.0/` remain immutable historical artifacts.

The current example uses invented titles, organizations, identifiers, summaries, and relationships under Apache-2.0. It exercises built-in Movie, Episode, Special, and Short Watchable Types, the custom Lantern Signal Type, Series, Seasons, every relationship type, memberships, release facts, external identifiers, and provenance without copying or implying endorsement by a real franchise.

Verify it with:

```bash
npm ci
npm run verify:example
```

Regenerate it under repository-local `dist/` with `npm run build:example`; independent builds must be byte-identical to this committed artifact.

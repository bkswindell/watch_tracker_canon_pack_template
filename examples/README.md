# Examples

## TL;DR

`lantern-vale-0.1.0/` is the compiled, independently verifiable release of the fictional Pack authored in the repository root.

The example uses invented titles, organizations, identifiers, summaries, and relationships under Apache-2.0. It exercises Movies, Episodes, Specials, Shorts, Series, Seasons, every contract `0.1.0` relationship type, memberships, release facts, external identifiers, and provenance without copying or implying endorsement by a real franchise.

Verify it with:

```bash
npm ci
npm run verify:example
```

Regenerate it under repository-local `dist/` with `npm run build:example`; independent builds must be byte-identical to this committed artifact.

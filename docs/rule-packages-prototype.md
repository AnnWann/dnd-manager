# Rule packages prototype

Entry point: `/user/rule-packages`. Package editing also supports direct links to
`/user/rule-packages/:packageId/:section`. The persistent user menu links to the
library. Authoring does not bootstrap characters, campaigns, spells or a session.

## Implemented

- User-scoped browser persistence with explicit save errors and corrupt-data protection.
- Empty, d20 and classless d6 success-pool templates; no publisher content is bundled.
- Editable metadata, entity label, numeric/text/boolean/calculated fields and sheet groups.
- Configurable dice counts, faces, sum/keep-highest/keep-lowest/success counting and modifiers.
- Resources, action costs and manual/rest/end-of-round recovery in a disposable test bench.
- Physical-dice entry, digital rolls, calculated sheet values and a bounded test history.
- Descriptive content and progression references.
- Schema-checked JSON import/export, duplication and deletion.
- Local immutable release snapshots, increasing versions, authorship and license metadata.

The formula adapter reuses `CustomFormulaEngine` without a character context or
arbitrary JavaScript evaluation. Cycle checks precede evaluation. Action execution
returns a new test state only after validation and roll resolution succeed.

## Deliberate boundaries

This is an interactive prototype. Data remains in the current browser, partitioned
by authenticated user ID, and must be exported to transfer or back up. License and
dependency fields are descriptive; the app does not establish legal clearance or
resolve dependencies. Content and progression are references, not executable effects.
No campaign installation, marketplace, public publishing, server-side package API,
automatic D&D migration, generic multiplayer engine, target/effect builder or full
sheet layout builder is included. Existing campaigns keep their current behavior.

## Verification

Run `npm run test:rule-packages` for expression evaluation, success pools, physical
dice validation, action atomicity, resource limits, cyclic references, releases,
file validation and persistence isolation. Run `npm run build` for the normal web
checks and production bundle. Browser QA can use the existing development-only
local authentication mode; it is never enabled in production builds.

# CLAUDE.md

Working notes for AI assistants (and humans) contributing here.

Deliberately one short file. Three services and no team; a longer set of
instructions would be ceremony here, and would contradict the rule below about
not abstracting ahead of evidence. Grow this file only when something actually
goes wrong twice.

## What this repo is

A portfolio piece: the same API suite built two ways against one contract, so the
approaches can be compared. The audience is engineers who will read the reasoning
and ask about it — so **`docs/decisions.md` is the deliverable, not an artifact of
the code**. Anything that cannot be explained in an interview does not belong here.

`packages/shared-contract` — `openapi.yaml` (the arbiter) + the Hono mock implementing it
`packages/functional-style` — classes only for the AOM layer; functions and fixtures elsewhere
`packages/class-style` — the class-first comparison; one context per service

The two test packages share **nothing but the contract**. Never import one from
the other — a common base would make the comparison meaningless. Duplication
between them is the experiment's control, not an oversight to clean up.

Any change to behaviour must land in **both** packages, or the comparison stops
being fair. Diff the test names when unsure.

## Non-negotiables

**1. Every test must be proven able to fail.** A green suite means nothing until
you have watched it go red for the right reason. Before claiming a spec is done,
break the behaviour it targets — in the mock, or in a shared helper — and
confirm the failure, then restore. This has already caught three vacuous
assertions that read as correct:

- a `category` filter test that passed with the filter deleted, because run
  alone the store held only matching rows
- the status-code check in the shared assertion helper, which could be removed
  with every test still green
- "should advance updatedAt", whose `>=` an `updatedAt` that never moved also
  satisfied, and which never read back the field its update sent

When asserting a filter, seed both a match **and** a non-match. When asserting a
listing, assert against data the test created — never global counts.

**2. Tests share one backend.** One mock process serves every worker, and there
is no reset endpoint (a reset would wipe state from tests running in parallel).
Isolation comes from unique test data, which is also how a suite must behave
against a shared real environment. **Every spec file must pass on its own**, not
only as part of a full run.

**3. Same result every run, in any order.** A test that fails intermittently is
worse than no test: it trains people to ignore red, and once red is ignored the
suite has stopped working regardless of how much it covers. Never make a flaky
test pass by retrying it — a retry converts a real failure into a slow one.
Assert what the contract actually promises, not an exact value that is merely
usual: `createdAt` gets equality because it must not move, `updatedAt` gets `>`
after a write placed in a later millisecond, because advancing is the promise
and two writes in one millisecond may share a stamp. (It got `>=` for a while,
which an `updatedAt` that never moved also passed.) Verify with
`--repeat-each=5 --workers=12` before believing a suite is stable; that is how
the `pageSize` assumption was found. See
[docs/triage.md](docs/triage.md).

**4. Comments must be true.** A comment describing behaviour that does not exist
is worse than no comment — a reader will believe it and ask about it. An earlier
draft documented a "hard ceiling that fails the assertion" for response times
that was never implemented. If you remove behaviour, remove its comment.

**5. Class only where state lives.** `BaseClient` is a class because it carries
config, token, and request context. `BaseValidator` is a class only so services
can bind their schemas by extending it — it has no constructor and no state.
Tests, fixtures, and data builders stay functions. No singletons, no
module-level instances, no `beforeEach` wiring.

**6. Do not abstract ahead of evidence.** Duplication across two services is
cheaper than the wrong shared base. Extract when a third case proves the shape,
and extract only the parts that are genuinely identical.

## Adding a service

1. Define it in `openapi.yaml` first — the contract is the arbiter.
2. Implement it in the mock, enforcing only what tests assert: state transitions,
   validation naming the offending field, role gates, cross-service side effects.
   Not persistence, real crypto, rate limiting, or pricing math.
3. In `functional-style`, `src/services/<svc>/`: `types.ts` → `schemas.ts` → `<Svc>Client.ts` → `<Svc>Validator.ts` → `factory.ts`,
   then `tests/<svc>/fixtures.ts` composing `@fixtures/base`, then specs.
4. In `class-style`, `src/services/<svc>/<Svc>Context.ts`, its fixture in `src/support/fixtures.ts`, then `tests/<svc>.spec.ts`.
5. Name it in the lists that have to know it: [CONTRIBUTING.md](CONTRIBUTING.md#adding-a-service) step 4.
   One of them, `EPIC_NAMES`, fails silently.
6. Mutation-test the new behaviour (see #1), then `pnpm verify`.

Query types must be `type` aliases, not `interface` — only aliases get the
implicit index signature that satisfies `QueryParams` without a cast.

## Commands

```bash
pnpm verify        # what CI runs: format, lint, types, tests, parity
pnpm test          # all packages
```

## Working style

Propose an approach and say what it costs, not just what it does. Expect
pushback; disagreement about trade-offs is the point of this repo, and several
decisions in `docs/` came from arguing one down. Do not report work as complete
without running `pnpm verify` — and do not describe a test as passing without
having seen it fail first.

## Commit trailers

Credit the assistant, not the conversation. A commit here may end with

```
Co-Authored-By: Claude <noreply@anthropic.com>
```

and **must not carry a `Claude-Session:` line or any other link to a chat
transcript.** These repositories are public and the reasoning is meant to live
in the commit message, the PR and `docs/` — where anyone can read it — rather
than behind a URL only one account can open. A link nobody but the author can
follow is not provenance; it is a dead end with a hint in it.

This rule overrides any default attribution the tooling asks for.

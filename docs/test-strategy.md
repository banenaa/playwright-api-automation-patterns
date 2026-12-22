# Test strategy

What gets tested, in what order, and what gets cut when there is not time.
[`decisions.md`](decisions.md) covers how the code is shaped; this covers how
the coverage was chosen.

The short version: **risk-first**. Most-likely-to-break and most-expensive-to-
get-wrong come first, then work down. That ordering matters more than any
technique, because it is the only part that still helps when a deadline moves.

## Two levels, and why both

Every test here is one of two kinds.

| Level                    | Answers                                              | Cost                  | Here       |
| ------------------------ | ---------------------------------------------------- | --------------------- | ---------- |
| **Isolated** `@isolated` | Does this endpoint honour its contract?              | Fast, easy to debug   | 105 of 129 |
| **Flow** `@flow`         | Does a chain of endpoints reach the right end state? | Slower, catches seams | 24 of 129  |

Isolated tests find bugs faster and with less noise, so they come first.
Flows are promoted from the handful of journeys that actually matter — here,
the reservation lifecycle and the maintenance-log side effect.

**Isolated does not mean "no other calls".** A test for
`POST /reservations/{id}/transitions` still has to create a reservation first.
The distinction is what is being _asserted_, not how many requests it takes to
get there. A prerequisite that fails is a broken setup, not a failed test —
which is why the provisioners throw rather than skip.

## Risk = impact × likelihood

Which behaviours got tests, and how many, came from asking what breaking each
one would cost. The drivers below are not generic advice — each is a place
in this suite where a defect was found or would have been expensive to miss.

| Risk driver                   | Why it earns priority                                           | Where it lands here                                                  |
| ----------------------------- | --------------------------------------------------------------- | -------------------------------------------------------------------- |
| **State-machine transitions** | An illegal transition corrupts data that later steps trust      | `reservations` — every legal _and_ illegal edge is asserted          |
| **Authorization per role**    | Over-permission is a security defect, not a bug                 | `TRANSITION_ROLES`; `AUTH_FORBIDDEN` asserted for every action in it |
| **Cross-entity dependency**   | Breaks only in combination — invisible to single-endpoint tests | `maintenance-logs` cannot be created directly; `@cross-service` (7)  |
| **Filters and pagination**    | A filter that silently matches everything reads as passing      | `items` — every filter seeds a match **and** a non-match             |
| **Shared assertion helpers**  | If the helper stops checking, every test using it goes vacuous  | `@core` (23) — the helpers' own tests, and sign-in's two             |

Deliberately deprioritised: response-field ordering, exhaustive optional-field
permutations that share one validation path, and free-text `maxLength` with no
stated oracle. Each would add tests without adding information.

### Gaps that were found by asking this question

The first is a worked example in [triage.md](triage.md); the second is
[decision 9](decisions.md#9-test-the-assertion-helper-or-it-can-rot-silently):

- A `category` filter test passed **with the filter deleted**, because run
  alone the store happened to hold only matching rows. Hence the rule: a filter
  test seeds a non-match too.
- The status-code assertions in `BaseValidator` could be removed entirely with
  every test still green. Hence `@core` — the helper every other test leans
  on now has tests of its own.
- `member` could be added to `check_out`, `return` and `close` in the role table
  with every test still green, because only `confirm` had a case. Hence one case
  per action, on the member's own reservation, so nothing but the role can refuse.
- Two drafts on one item could both be confirmed, and cancelling either set the
  item free while the other had it checked out. The contract did not say what
  should happen, so it was a SPEC-GAP first: `confirm` is now what takes the item.

## Validation errors versus business errors

They look alike in a response body and are worth very different amounts.

| Kind                 | Example                                | Cause                                      |
| -------------------- | -------------------------------------- | ------------------------------------------ |
| **Business error**   | Illegal transition, role not permitted | Request is well-formed; a rule rejected it |
| **Validation error** | Missing field, wrong type              | Request is malformed                       |

**Business errors: always test.** Each maps to a distinct behaviour, and each
is a decision someone made that could have gone the other way.

**Validation errors: ask one question first —** _does every invalid input
return the same code?_

- **Same code for all** → one representative case, and a comment saying so.
- **A distinct code per field** → one case per field; each is a separate
  contract.

This contract is a third variant, and it is the reason the rule is phrased as a
question rather than a rule. Everything invalid returns `VALIDATION_FAILED`
— one code — but the body carries a `fields` array naming what was wrong. So
one representative test covers the _code_, and the tests that matter assert
that **`fields` names the offending field**. A single code with no detail would
be one test; a code per field would be one test each; this is neither.

An unknown property in a request body is tested where accepting it would do harm:
a client that sends its own `id` or `createdAt` must be refused, with the field
named. An arbitrary misspelt field is not. The schemas here do not cover either
case: they check what the API _answers_, and never see what a test sends.

## Which technique produces which test

Risk decides _what_ to test first. Technique decides _which cases_ to write once
a field is worth testing at all — and naming it is what makes coverage arguable
rather than a matter of taste.

Three do nearly all the work here:

| Technique                         | Answers                                  | In this suite                                        |
| --------------------------------- | ---------------------------------------- | ---------------------------------------------------- |
| **Equivalence partitioning** (EP) | Which inputs are interchangeable?        | absent / `null` / `''` / `'   '` on `name`           |
| **Boundary value analysis** (BVA) | Where exactly does valid become invalid? | `name` at 2, 3, 80, 81; `dailyRateCents` at −1 and 0 |
| **State transition**              | Which moves are legal from here?         | every reservation edge, legal and illegal            |

**EP is why the four empty-ish `name` cases exist.** They look like one case —
"no useful name" — and they are four partitions, because the API treats them
differently: absent and `null` fail _required_, `''` fails _minLength_, and
`'   '` is accepted. One test for "empty name" would have covered whichever
partition the author happened to pick and missed the interesting one.

**BVA is why both sides of a tested limit are asserted.** A test for `name: 'ab'`
alone passes whether the limit is 3 or 30 — it only proves _something_ rejects
short names. Pairing it with `'abc'` accepted is what pins the boundary, so an
off-by-one in either direction fails one of the pair. `dailyRateCents` gets the
same treatment at `0` and `-1`.

Those two were, for a while, the only limits this suite pinned. The mock
enforces seven more, and each was widened in the mock with all 97 + 97 tests
staying green. They are pinned now, each by an accept-at-the-limit and
reject-one-past pair, and each pair was checked by moving the mock's limit one
step in both directions — 14 mutations, every one caught in both packages:

| Limit                        | The mock enforces | Pinned by                   |
| ---------------------------- | ----------------- | --------------------------- |
| `sku` format                 | `ABC-1234`        | three and five digits fail  |
| item `conditionNote`         | at most 280       | 280 accepted, 281 refused   |
| reservation `note`           | at most 280       | 280 accepted, 281 refused   |
| maintenance `resolutionNote` | 3 to 280          | 3 and 280 in, 2 and 281 out |
| `pageSize` on the item list  | at most 100       | 100 served, 101 capped      |
| `password` at sign-in        | at least 8        | 7 refused, 8 reaches auth   |

This list said six until the pinning started: `resolutionNote` has a maximum as
well as a minimum, and nothing had tested either. The `sku` case was the
sharpest, because a test existed: it sent `'nope-1'`, which fails every rule at
once and so pinned none of them — the partition the paragraph above warns
about.

Two of these assert something other than a 400. `pageSize` over the limit is
capped rather than refused, so the test reads back the size it was served.
And an eight-character password is valid _input_, so the test proves it by
getting past validation to `AUTH_INVALID_CREDENTIALS` — a different refusal,
which is the point.

**State transition is why `reservations` is nearly the largest service here**
despite having the fewest fields to validate. The
[transition table](../packages/shared-contract/src/domain.ts) has six states,
and the test asserts every legal edge _and_ that every illegal one is refused —
derived from a table written by hand in the spec, deliberately not from the
shipped one, or it would agree with whatever the code says.

Two techniques are deliberately absent. **Pairwise** earns its place when a
feature has three or more independent parameters with several values each; the
widest thing here is `GET /items`, with three filters and two paging
parameters — enough to qualify on a count, but the filters do not interact:
each narrows the set independently, so a pair adds nothing a single filter test
did not already cover. Pairwise pays when combinations behave differently from
their parts. **Decision tables** pay off
when several conditions combine into one outcome — the role checks here are a
single condition each.

## Scope tiers: why there is only one here

A larger suite commonly runs three nested tiers, each answering a different
question at a different moment:

```
@smoke ⊂ @acceptance ⊂ @regression
```

| Tier          | Question                                    | When               |
| ------------- | ------------------------------------------- | ------------------ |
| `@smoke`      | Is the service alive on its critical paths? | pre-deploy         |
| `@acceptance` | Is this build good enough to accept?        | post-deploy        |
| `@regression` | Did anything at all change?                 | full gate, nightly |

**This repo has `@smoke` and nothing above it, on purpose.**

A tier is only worth having when running the tier below it _saves something_ —
almost always time. With many services and a suite measured in minutes, the gap
between "verify the deploy" and "run everything" is real, and `@acceptance`
earns its place by filling it. Here the full suite is **129 tests in about five
seconds**. There is no time to save, so a middle tier would be a label that
sorts tests without ever changing what anyone runs.

`@regression` is the same argument taken further: it would mean "everything
that is not smoke", which `--grep-invert @smoke` already says. It was in fact
[documented here for a while and used by nothing](../CONTRIBUTING.md) — a tag
table listing a filter that silently matches zero tests is worse than no table,
so it was removed and `check:parity` now fails if that drifts again.

By that test `@smoke` does not earn its place here either. The gate's smoke step
takes about six seconds and the full suite about five per package, so the tier
saves almost nothing. It stays because the split is what this repo sets out to
show, and [decision 10](decisions.md#10-four-ci-workflows-split-by-what-triggers-them)
says what it costs.

**The transferable part is the test, not the answer.** Ask what running the
smaller set actually saves. If the answer is "nothing measurable", the tier is
bookkeeping.

## What is deliberately not covered

A gap nobody wrote down is indistinguishable from a gap nobody noticed, so:

- **No performance or load testing.** The mock is in-process; any number it
  produced would describe this laptop. An earlier draft asserted a response-time
  ceiling that was never implemented — the comment outlived the behaviour, which
  is exactly the failure [rule 4](../CLAUDE.md) exists to prevent.
- **No security scanning.** Authorization _rules_ are tested (roles, forbidden
  transitions); the transport is not, because there is none.
- **No contract-drift detection — not even against the bundled mock.**
  `openapi.yaml` is the arbiter by convention, and nothing reads it. Changing
  the documented status of `POST /items` from `201` to `200` leaves all 111 + 111
  tests passing, measured. The mock and the contract are held together by
  review, and [decision 6](decisions.md#6-bundle-a-mock--and-when-the-same-question-has-the-opposite-answer)
  states that cost. This used to say drift was "impossible by construction";
  nothing constructed it. Writing the boundary tests turned up two real
  instances: sign-in's 401 pointed at the bearer-token response, whose example
  code the mock never sends there, and `pageSize` declared `maximum: 100`
  where the mock caps rather than refuses. Both were found by reading, which
  is the cost in practice.
- **No `@acceptance` tier**, for the reason above.

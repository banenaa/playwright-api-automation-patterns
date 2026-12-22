#!/usr/bin/env node
/**
 * Both suites must cover the same behaviours.
 *
 * The comparison this repo is built on only means something if neither side is
 * quietly better tested. That was not hypothetical: an early draft of
 * `class-style` was missing two authentication cases, so one suite was strictly
 * better protected for reasons unrelated to its style.
 *
 * Counting is the cheap approximation. It will not notice two differently-named
 * tests covering different things, but it does catch the failure that actually
 * happened — a behaviour added to one package and forgotten in the other.
 */

import { execFileSync } from 'node:child_process'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = fileURLToPath(new URL('..', import.meta.url))

const PACKAGES = ['functional-style', 'class-style']

/**
 * A test as the parity check knows it: its title, then its tags sorted.
 *
 * Tags are options (`{ tag: '@smoke' }`) and a group's reach its tests, so the title alone
 * does not carry them; Playwright's JSON list gives each spec its full set, without the `@`,
 * and a group nested in a group with the same tag lists it twice, so the set is what is compared.
 */
const testKey = (spec) =>
  `${spec.title} ${[...new Set(spec.tags ?? [])]
    .sort()
    .map((t) => `@${t}`)
    .join(' ')}`.trim()

/** Test titles reported by Playwright's list reporter, one per line. */
function listTests(pkg) {
  const raw = execFileSync('pnpm', ['exec', 'playwright', 'test', '--list', '--reporter=json'], {
    cwd: `${ROOT}packages/${pkg}`,
    encoding: 'utf8',
    maxBuffer: 32 * 1024 * 1024,
  })

  const report = JSON.parse(raw)
  const titles = []

  const walk = (suites) => {
    for (const suite of suites ?? []) {
      for (const spec of suite.specs ?? []) titles.push(testKey(spec))
      walk(suite.suites)
    }
  }
  walk(report.suites)

  return titles.sort()
}

const counts = {}
for (const pkg of PACKAGES) {
  counts[pkg] = listTests(pkg)
  console.log(`${pkg}: ${counts[pkg].length} tests`)
}

const [a, b] = PACKAGES
if (counts[a].length !== counts[b].length) {
  console.error(
    `\n✖ check:parity — ${a} has ${counts[a].length} tests, ${b} has ${counts[b].length}.\n`,
  )
  console.error('Both suites must cover the same behaviours, or the comparison in')
  console.error('docs/comparison.md is not a fair one. Add the missing case, or —')
  console.error('if the difference is deliberate — say so there and update this check.\n')
  process.exit(1)
}

console.log('\n✓ check:parity — both suites cover the same number of behaviours')

/**
 * The same count is not the same tests.
 *
 * One commit that removes a test from a package and adds another leaves every
 * total unchanged, so the count above cannot see it, and neither can the count
 * documented below. This compares the titles themselves: each package's list,
 * as a multiset (two tests may share a title in different groups), must be the
 * other's.
 *
 * Each test is compared by its own title and its tags (the full set, so a tag on one
 * package's test and not the other's is a difference too, which the count of tags per
 * package could not show), and not by the group it sits in: the groups are named for the style (`BaseValidator` in one,
 * `ResponseAssert` in the other) and are meant to differ.
 *
 * The cost: renaming a test in one package turns this red until the other is
 * renamed too, which is the point, and it is how two titles that had drifted
 * apart by a few words were found. Where the two packages really test different
 * things, because the style gives them different helpers, the pair is named
 * below with the reason, and an entry that no longer matches anything is itself
 * an error, so the list cannot outlive what it excuses.
 */
const DIFFERENT_ON_PURPOSE = [
  {
    functional: 'should accept a well-formed success response',
    class: 'should return the payload of a well-formed response',
    why: '`BaseValidator.expectSuccess` asserts and returns nothing; `ResponseAssert.payload` returns the parsed payload. Different helpers, so different tests of them.',
  },
  {
    functional: 'should accept a well-formed error response',
    class: 'should return the envelope of a well-formed error',
    why: 'Same pair for errors: `expectError` asserts, `ResponseAssert.envelope` returns.',
  },
]

const tally = (titles) => titles.reduce((m, t) => m.set(t, (m.get(t) ?? 0) + 1), new Map())
const onlyIn = (x, y) =>
  [...x].flatMap(([title, n]) => Array(Math.max(0, n - (y.get(title) ?? 0))).fill(title))

const inA = tally(counts[a])
const inB = tally(counts[b])
const missingFrom = { [a]: onlyIn(inB, inA), [b]: onlyIn(inA, inB) }

const titleOf = (key) => key.replace(/(?: @[\w-]+)+$/, '')
const tagsOf = (key) => key.slice(titleOf(key).length)

const excused = { [a]: new Set(), [b]: new Set() }
const staleExcuses = []
for (const pair of DIFFERENT_ON_PURPOSE) {
  // Both must still be unmatched, and carry the same tags: a pair that differs in what it
  // is tagged is not the difference that was written down.
  const f = missingFrom[b].find((k) => titleOf(k) === pair.functional)
  const c = missingFrom[a].find((k) => titleOf(k) === pair.class)
  if (f !== undefined && c !== undefined && tagsOf(f) === tagsOf(c)) {
    excused[b].add(f)
    excused[a].add(c)
  } else {
    staleExcuses.push(pair)
  }
}
const unmatched = {
  [a]: missingFrom[b].filter((t) => !excused[b].has(t)),
  [b]: missingFrom[a].filter((t) => !excused[a].has(t)),
}

if (unmatched[a].length + unmatched[b].length > 0 || staleExcuses.length > 0) {
  console.error(
    '\n✖ check:parity — the two suites have the same number of tests, not the same tests.\n',
  )
  for (const t of unmatched[a]) console.error(`  only in ${a}: ${t}`)
  for (const t of unmatched[b]) console.error(`  only in ${b}: ${t}`)
  for (const pair of staleExcuses) {
    console.error(
      `  listed as different on purpose, but no longer: "${pair.functional}" / "${pair.class}"`,
    )
  }
  console.error(
    '\nGive the test the same title and tags in both, or — if the style really gives it a',
  )
  console.error('different helper — add the pair to DIFFERENT_ON_PURPOSE with the reason.\n')
  process.exit(1)
}

console.log(
  `✓ check:parity — every test, by title and tags, is in both suites (${DIFFERENT_ON_PURPOSE.length} pairs differ on purpose, with reasons)`,
)

/**
 * A skipped test is not a covered behaviour, but Playwright still lists it —
 * so the count above, and the documented count below, both went on agreeing
 * with a test that never runs. `test.skip` on one test in class-style left
 * every part of this check green.
 *
 * Refused outright. docs/triage.md allows a skip with a written reason when a
 * behaviour cannot be reached, and says nothing is skipped for that reason
 * today: the mock is bundled, so any state the API can reach, a test can. The
 * cost: the day a suite points at a real environment and a skip becomes
 * honest, this needs an allowlist naming each one and its reason.
 *
 * Read from source rather than from the list, because a skip inside a test
 * body is only decided when the test runs. Comments are removed first, so a
 * commented-out test counts as gone rather than as covered.
 */
const skipped = []
for (const pkg of PACKAGES) {
  for (const file of walkTs(join(ROOT, 'packages', pkg, 'tests'))) {
    if (!file.endsWith('.spec.ts')) continue
    const lines = readFileSync(file, 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, (block) => block.replace(/[^\n]/g, ''))
      .replace(/^[ \t]*\/\/.*$/gm, '')
      .split('\n')
    for (const [index, line] of lines.entries()) {
      const m = /\btest(?:\.describe)?\.(?:skip|fixme|fail)\s*\(/.exec(line)
      if (m) {
        const call = m[0].replace(/\s*\($/, '')
        skipped.push(`${file.slice(ROOT.length)}:${index + 1} calls ${call}`)
      }
    }
  }
}

if (skipped.length > 0) {
  console.error('\n✖ check:parity — a test that does not run is counted as a behaviour covered.\n')
  for (const problem of skipped) console.error(`  ${problem}`)
  console.error('\nMake it pass, or remove it from both packages and say so in the docs.\n')
  process.exit(1)
}

console.log('✓ check:parity — neither suite skips a test')

/**
 * The count the docs advertise must be the count the suite has.
 *
 * Not hypothetical either: the README and comparison.md both said 82 for a
 * while after the suites reached 83. A number in prose has no way to notice it
 * has gone stale, and a reader who counts and finds a different answer has
 * every reason to distrust the rest of the document.
 */
const actual = counts[a].length

const CLAIMS = [
  { file: 'README.md', pattern: /(\d+) tests each/ },
  { file: 'docs/comparison.md', pattern: /\| Same test count\s*\|\s*(\d+) each/ },
]

const stale = []
for (const { file, pattern } of CLAIMS) {
  const text = readFileSync(join(ROOT, file), 'utf8')
  const match = pattern.exec(text)
  if (!match) {
    stale.push(`${file}: could not find the test-count claim this check guards`)
  } else if (Number(match[1]) !== actual) {
    stale.push(`${file}: claims ${match[1]} tests, suite has ${actual}`)
  }
}

if (stale.length > 0) {
  console.error('\n✖ check:parity — the docs advertise a stale test count.\n')
  for (const problem of stale) console.error(`  ${problem}`)
  console.error('\nUpdate the number, or the claim stops being true.\n')
  process.exit(1)
}

console.log(`✓ check:parity — the documented count (${actual}) matches the suite`)

/**
 * The tags CONTRIBUTING.md documents must be the tags the suite uses.
 *
 * This is not hypothetical: the tag table listed `@regression` while no test
 * carried it. Documentation that describes a tag nobody applies sends
 * a reader to run a filter that silently matches nothing — worse than saying
 * nothing, because it looks authoritative.
 */
/**
 * Only the table rows count as claims. The prose beneath it names tags
 * deliberately *not* used — `@regression`, the priority tags — and explains
 * why; treating a mention as a claim would make that explanation unwritable.
 */
const contributing = readFileSync(join(ROOT, 'CONTRIBUTING.md'), 'utf8')
const tagTable = contributing.slice(
  contributing.indexOf('| Tag '),
  contributing.indexOf('**There is deliberately no'),
)

const documented = new Set(
  [...tagTable.matchAll(/`(@[a-z-]+)`/g)]
    .map((m) => m[1])
    // `@<service>` is a placeholder; the concrete names appear beside it.
    .filter((t) => t !== '@<service>'),
)

const used = new Set()
for (const pkg of PACKAGES) {
  const raw = execFileSync('grep', ['-rohE', "'@[a-z-]+'", 'tests'], {
    cwd: `${ROOT}packages/${pkg}`,
    encoding: 'utf8',
  })
  for (const match of raw.split('\n')) {
    const tag = match.replace(/'/g, '').trim()
    if (tag) used.add(tag)
  }
}

const undocumented = [...used].filter((t) => !documented.has(t)).sort()
const unused = [...documented].filter((t) => !used.has(t)).sort()

if (undocumented.length > 0 || unused.length > 0) {
  console.error('\n✖ check:parity — the tag table and the suite disagree.\n')
  if (undocumented.length > 0) {
    console.error(`  used but not documented: ${undocumented.join(', ')}`)
  }
  if (unused.length > 0) {
    console.error(`  documented but unused:   ${unused.join(', ')}`)
  }
  console.error('\nUpdate the Tags table in CONTRIBUTING.md, or drop the tag.\n')
  process.exit(1)
}

console.log(`✓ check:parity — ${used.size} tags, all documented and all in use`)

/**
 * A tag nobody can select is a slice nobody can run.
 *
 * `@cross-service` was used by five tests, named in test-strategy.md as one of
 * the risk drivers the suite exists for, and listed in the tag table — and it
 * was missing from `on-demand.yml`, so it could be reached neither from the
 * Actions tab nor from the dashboard. Nothing was red: the tag worked, the
 * docs were accurate, and the only symptom was a dropdown one entry short.
 *
 * The comparison is exact in both directions rather than "every tag is
 * offered". An option that matches no tag is the worse failure — GitHub
 * accepts the dispatch, `--grep` matches nothing, and the run reports a green
 * nothing. The cost is that a scope which is deliberately not a tag (the UI
 * suite slices by spec filename, for instance) would have to be excluded here
 * by hand; this suite has no such scope, and inventing the exclusion list
 * before there is anything to put in it would only weaken the check.
 */
const workflow = readFileSync(join(ROOT, '.github/workflows/on-demand.yml'), 'utf8')

// The block is written by hand in a fixed shape, so a regex reads it without
// adding a YAML parser for one line. If it stops matching, the check fails
// loudly rather than quietly finding nothing.
const optionsMatch = /scope:[\s\S]*?options:\s*\n?\s*\[([^\]]+)\]/.exec(workflow)
if (!optionsMatch) {
  console.error('\n✖ check:parity — could not read the scope options in on-demand.yml.\n')
  console.error('The check that every tag is runnable cannot run. Fix the regex in')
  console.error('scripts/check-parity.mjs, or the shape of the options block.\n')
  process.exit(1)
}

// `all` is the escape hatch that runs everything, not a tag.
const offered = new Set(
  optionsMatch[1]
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s && s !== 'all'),
)
const tagNames = new Set([...used].map((t) => t.slice(1)))

const unrunnable = [...tagNames].filter((t) => !offered.has(t)).sort()
const emptyScopes = [...offered].filter((t) => !tagNames.has(t)).sort()

if (unrunnable.length > 0 || emptyScopes.length > 0) {
  console.error('\n✖ check:parity — on-demand.yml and the suite disagree about scopes.\n')
  if (unrunnable.length > 0) {
    console.error(`  tagged but not offered: ${unrunnable.join(', ')}`)
    console.error('  → those tests cannot be run on demand by anyone.')
  }
  if (emptyScopes.length > 0) {
    console.error(`  offered but not a tag:  ${emptyScopes.join(', ')}`)
    console.error('  → choosing one dispatches a run that matches no tests.')
  }
  console.error('\nUpdate the options in .github/workflows/on-demand.yml.\n')
  process.exit(1)
}

console.log(`✓ check:parity — all ${offered.size} tags are runnable from on-demand.yml`)

/**
 * The second tag has to be a tag the scope list also offers.
 *
 * `tag` narrows `scope`: the run is the tests carrying both. A value that is
 * not a tag matches nothing, and with the two joined by AND the run reports a
 * failure for tests that never existed — the failure is loud, but it names no
 * culprit. It must also offer `all` and default to it: GitHub refuses a
 * `choice` whose default is not one of its options, and `all` is how "no second
 * tag" is said.
 */
const tagMatch = /\n {6}tag:[\s\S]*?default:\s*'([^']*)'[\s\S]*?options:\s*\[([^\]]+)\]/.exec(
  workflow,
)
if (!tagMatch) {
  console.error('\n✖ check:parity — could not read the tag input in on-demand.yml.\n')
  process.exit(1)
}
const tagDefault = tagMatch[1]
const tagOptions = tagMatch[2].split(',').map((s) => s.trim())
const notScopes = tagOptions.filter((o) => o !== 'all' && !offered.has(o))
if (tagDefault !== 'all' || !tagOptions.includes('all') || notScopes.length > 0) {
  console.error('\n✖ check:parity — the `tag` input in on-demand.yml is not what it should be.\n')
  if (tagDefault !== 'all') console.error(`  default is '${tagDefault}'; it must be 'all'`)
  if (!tagOptions.includes('all')) console.error("  options must include 'all'")
  if (notScopes.length > 0) {
    console.error(`  offered but not a scope tag: ${notScopes.join(', ')}`)
  }
  console.error('')
  process.exit(1)
}
console.log(
  `✓ check:parity — the tag input narrows by ${tagOptions.length - 1} tags, all of them scopes`,
)

/**
 * A `both` run has to run both, whichever one fails first.
 *
 * pnpm stops a multi-package `exec` at the first package that fails, so a red
 * functional-style run never started class-style. Nothing errored: the job
 * went red for the right reason, the dashboard recorded 111 tests instead of
 * 222, and the report held one style. A run that exists to be the evidence
 * that something once passed or failed cannot lose half of it that way, and
 * the only symptom is a total that is not what it was the time before.
 *
 * Read from the `both` branch of the filter rather than from anywhere in the
 * file, so a `--no-bail` left in a comment does not satisfy it.
 */
const bothFilter = /\n\s*both\) FILTER="([^"]*)"/.exec(workflow)
if (!bothFilter) {
  console.error('\n✖ check:parity — could not read the `both` filter in on-demand.yml.\n')
  process.exit(1)
}
if (!/(^|\s)--no-bail(\s|$)/.test(bothFilter[1])) {
  console.error('\n✖ check:parity — a `both` run in on-demand.yml can skip a style.\n')
  console.error(`  filter: ${bothFilter[1]}`)
  console.error('  → pnpm stops at the first package that fails, so when one style is red the')
  console.error('    other never runs. Add `--no-bail` to the filter.\n')
  process.exit(1)
}
console.log('✓ check:parity — a `both` run runs both styles even when the first one fails')

/**
 * The per-tag counts the strategy doc quotes must be the counts that exist.
 *
 * These are the numbers a reader checks first, because they are the easiest to
 * check. The suite's own titles are the source of truth — the counts come from
 * `--list --grep`, not from anything hand-maintained.
 */
const tagCounts = new Map()
for (const tag of used) {
  const listed = execFileSync(
    'pnpm',
    ['exec', 'playwright', 'test', '--list', '--grep', tag, '--reporter=json'],
    { cwd: `${ROOT}packages/${PACKAGES[0]}`, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 },
  )

  let n = 0
  const countSpecs = (suites) => {
    for (const suite of suites ?? []) {
      n += (suite.specs ?? []).length
      countSpecs(suite.suites)
    }
  }
  countSpecs(JSON.parse(listed).suites)
  tagCounts.set(tag, n)
}

const strategy = readFileSync(join(ROOT, 'docs/test-strategy.md'), 'utf8')

const STRATEGY_CLAIMS = [
  ['@isolated', /`@isolated`.*?\|\s*(\d+) of \d+\s*\|/s],
  ['@flow', /`@flow`.*?\|\s*(\d+) of \d+\s*\|/s],
  ['@cross-service', /`@cross-service` \((\d+)\)/],
  ['@core', /`@core` \((\d+)\)/],
]

const wrong = []
for (const [tag, pattern] of STRATEGY_CLAIMS) {
  const match = pattern.exec(strategy)
  if (!match) {
    wrong.push(`docs/test-strategy.md: could not find the ${tag} count this check guards`)
  } else if (Number(match[1]) !== tagCounts.get(tag)) {
    wrong.push(
      `docs/test-strategy.md: claims ${match[1]} ${tag} tests, suite has ${tagCounts.get(tag)}`,
    )
  }
}

// The doc also states the total in prose.
const totalClaim = /\*\*(\d+) tests in about /.exec(strategy)
if (!totalClaim) {
  wrong.push('docs/test-strategy.md: could not find the total-test claim this check guards')
} else if (Number(totalClaim[1]) !== actual) {
  wrong.push(`docs/test-strategy.md: claims ${totalClaim[1]} tests, suite has ${actual}`)
}

if (wrong.length > 0) {
  console.error('\n✖ check:parity — docs/test-strategy.md quotes a stale count.\n')
  for (const problem of wrong) console.error(`  ${problem}`)
  console.error('\nUpdate the number, or the claim stops being true.\n')
  process.exit(1)
}

/**
 * CONTRIBUTING.md prints the same counts as a tag taxonomy block.
 *
 * Two files stating the same number is two chances for one to go stale, so
 * both are checked against the suite rather than against each other.
 */
const contributingCounts = [
  ['@smoke', /@smoke \((\d+)\)/],
  ['@isolated', /@isolated \((\d+)\)/],
  ['@flow', /@flow \((\d+)\)/],
  ['@items', /@items \((\d+)\)/],
  ['@reservations', /@reservations \((\d+)\)/],
  ['@maintenance-logs', /@maintenance-logs \((\d+)\)/],
  ['@core', /@core \((\d+)\)/],
  ['@cross-service', /@cross-service \((\d+)\)/],
]

for (const [tag, pattern] of contributingCounts) {
  const match = pattern.exec(contributing)
  if (!match) {
    wrong.push(`CONTRIBUTING.md: could not find the ${tag} count this check guards`)
  } else if (Number(match[1]) !== tagCounts.get(tag)) {
    wrong.push(`CONTRIBUTING.md: claims ${match[1]} ${tag} tests, suite has ${tagCounts.get(tag)}`)
  }
}

if (wrong.length > 0) {
  console.error('\n✖ check:parity — a documented tag count is stale.\n')
  for (const problem of wrong) console.error(`  ${problem}`)
  console.error('\nUpdate the number, or the claim stops being true.\n')
  process.exit(1)
}

console.log('✓ check:parity — the per-tag counts in test-strategy.md match the suite')
console.log('✓ check:parity — the tag taxonomy in CONTRIBUTING.md matches the suite')

// ── The measurement table in docs/comparison.md ─────────────────────────────
//
// The table says "measured, not estimated", and three of its four measured
// rows had drifted from the tree — 25 source files in functional-style, where
// the tree has 27. A number written down once
// is an estimate of the day it was written. So the four rows that
// can be measured are, on every run, with the method the table states:
// TypeScript files, and their non-blank, non-comment lines.

function* walkTs(dir) {
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry)
    if (statSync(path).isDirectory()) yield* walkTs(path)
    else if (path.endsWith('.ts')) yield path
  }
}

function measure(dir) {
  let files = 0
  let lines = 0
  let inBlockComment = false
  for (const file of walkTs(dir)) {
    files += 1
    for (const raw of readFileSync(file, 'utf8').split('\n')) {
      const line = raw.trim()
      if (inBlockComment) {
        if (line.includes('*/')) inBlockComment = false
        continue
      }
      if (line === '' || line.startsWith('//') || line.startsWith('*')) continue
      if (line.startsWith('/*')) {
        if (!line.includes('*/')) inBlockComment = true
        continue
      }
      lines += 1
    }
  }
  return { files, lines }
}

const comparison = readFileSync(join(ROOT, 'docs/comparison.md'), 'utf8')
const measured = Object.fromEntries(
  PACKAGES.map((pkg) => {
    const src = measure(join(ROOT, 'packages', pkg, 'src'))
    const tests = measure(join(ROOT, 'packages', pkg, 'tests'))
    return [
      pkg,
      {
        'source files': src.files,
        'test files': tests.files,
        'source lines': src.lines,
        'test lines': tests.lines,
      },
    ]
  }),
)

const tableWrong = []
for (const row of ['source files', 'test files', 'source lines', 'test lines']) {
  const match = new RegExp(`^\\|\\s*${row}\\s*\\|\\s*(\\d+)\\s*\\|\\s*(\\d+)\\s*\\|`, 'm').exec(
    comparison,
  )
  if (!match) {
    tableWrong.push(`docs/comparison.md: could not find the '${row}' row this check guards`)
    continue
  }
  PACKAGES.forEach((pkg, index) => {
    const claimed = Number(match[index + 1])
    const actual = measured[pkg][row]
    if (claimed !== actual) {
      tableWrong.push(`docs/comparison.md: ${pkg} ${row} claims ${claimed}, the tree has ${actual}`)
    }
  })
}

if (tableWrong.length > 0) {
  console.error('\n✖ check:parity — the measurement table has drifted.\n')
  for (const problem of tableWrong) console.error(`  ${problem}`)
  console.error('\nUpdate the table, and any prose that quotes it.\n')
  process.exit(1)
}

console.log('✓ check:parity — the measurement table in comparison.md matches the tree')

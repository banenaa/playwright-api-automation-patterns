/**
 * What an assertion calls itself, in the report and when it fails.
 *
 * Playwright names the step of `expect(value, message)` after the message, and
 * it does so whether the assertion passed or not. A message written for the
 * failure ("response did not match schema:", "expected 200, got 200 — body:
 * {…}") therefore sat in the report as a green step that read like an error,
 * with the whole body repeated in its title, one line, beside the pretty-printed
 * copy attached to the call.
 *
 * So each message here is a claim while it holds and says what broke when it
 * does not. The body stays where it already is — the response attached to the
 * call — and a failure carries only enough to see the cause from the dashboard's
 * one-line summary: the status that came back and the API's own `message`.
 *
 * Duplicated in both packages, like `allure-http`: each package is meant to be
 * readable on its own.
 */

/** The message for an assertion that holds, or for one that does not. */
export function said(ok: boolean, holds: string, broke: string): string {
  return ok ? holds : broke
}

/** The API's own account of what it did, as ` ("…")`, or nothing when it gave none. */
export function bodyHint(body: unknown): string {
  if (typeof body === 'string')
    return ` (not JSON: "${body.trim().replace(/\s+/g, ' ').slice(0, 80)}")`
  if (typeof body === 'object' && body !== null && 'message' in body) {
    const { message } = body as { message: unknown }
    if (typeof message === 'string' && message !== '') return ` ("${message}")`
  }
  return ''
}

/**
 * The body as JSON, or as the text it was.
 *
 * A gateway answers a 502 with a page of HTML. Parsing that first threw
 * "Unexpected token '<'" and the status, the one fact that says the environment
 * is down and not the API, never reached the report. Returned as text, it fails
 * the status check like any other wrong answer.
 */
export async function readBody(response: { text(): Promise<string> }): Promise<unknown> {
  const text = await response.text()
  try {
    return JSON.parse(text) as unknown
  } catch {
    return text
  }
}

export function statusMessage(expected: number, actual: number, body: unknown): string {
  return said(
    actual === expected,
    `status is ${expected}`,
    `expected ${expected}, got ${actual}${bodyHint(body)}`,
  )
}

/** `what` is the thing that was parsed: `response`, `error envelope` or `422 body`. */
export function schemaMessage(what: string, ok: boolean, issues: string): string {
  return said(ok, `${what} matches the schema`, `${what} did not match schema:\n${issues}`)
}

export function codeMessage(expected: string, actual: unknown): string {
  return said(
    actual === expected,
    `business code is '${expected}'`,
    `expected business code '${expected}', got '${String(actual)}'`,
  )
}

export function fieldMessage(field: string, named: string[]): string {
  return said(
    named.includes(field),
    `validation error names '${field}'`,
    `expected a validation error naming '${field}', got ${named.length > 0 ? named.map((n) => `'${n}'`).join(', ') : 'none'}`,
  )
}

/**
 * A list that has to match, said as a claim while it does and as the two lists
 * when it does not.
 *
 * The test of the transition table compares what the table allows with what the
 * state machine specifies, one state at a time, and its message was only which
 * state it was looking at. The dashboard shows the first line of a failure and
 * Playwright puts "Expected" and "Received" on the lines after it, so the
 * panel read "legal actions from CLOSED" and nothing about what was wrong.
 */
export function listMessage(label: string, expected: string[], actual: string[]): string {
  const shown = (items: string[]) => `[${items.join(', ')}]`
  return said(
    expected.length === actual.length && expected.every((item, i) => item === actual[i]),
    `${label} are ${shown(expected)}`,
    `${label}: expected ${shown(expected)}, got ${shown(actual)}`,
  )
}

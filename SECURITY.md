# Security policy

ts0 runs untrusted TypeScript and TSX in-process. A flaw at its boundary can
compromise the host, so the maintainers want to hear about it privately
first.

## Reporting a vulnerability

Report it through GitHub private vulnerability reporting: open the
[Security tab](https://github.com/brunnolou/ts0/security) and choose "Report a
vulnerability", or go to
<https://github.com/brunnolou/ts0/security/advisories/new>.

Do not open a public issue or pull request for a vulnerability.

Include:

- the package and its version, or the commit
- the smallest guest source or host data that reproduces it
- the host configuration that matters: limits, imports and grants, catalog,
  DOM policy, and style policy
- what happened and what should have happened
- the runtime or browser, with its version

## What counts as a vulnerability

The attacker controls guest source, call arguments and host import replies as
decoded data, the text stream read by the React section parser, and serialized
seed trees given to a catalog. The host controls grants, catalogs, DOM and
style policies, drivers, React components, and durable storage. See
[Scope and threat model](docs/security-review.md#scope-and-threat-model).

Report any case where attacker input:

- reaches a host object, a prototype, or ambient authority such as `eval`,
  `Function`, or `globalThis`, or returns a live reference to the host
- changes host state the host did not grant, such as a host prototype or a DOM
  node outside its slot
- does work that fuel and memory do not count, runs past its memory or stack
  limit, or blocks the host thread for seconds or crashes it, under default
  limits or a plausible host configuration
- passes catalog, DOM policy, or style validation and then runs script,
  navigates, fetches a URL, or injects CSS the host did not allow

## What does not count

- What a granted host import does. A guest can call a granted import with any
  arguments it computes, so the host must validate and authorize every call.
- Behavior listed in [Limitations](docs/limitations.md), and open findings in
  the [security review](docs/security-review.md#findings).
- Anything that needs a host outside the boundary contract: live JavaScript
  Proxies, forged host handles, mutated host prototypes, or write access to the
  host's own storage, such as a durable journal.

## Supported versions

Every package is a beta prerelease until 1.0. Fixes land on `main` and ship in
the next beta prerelease of the affected package. Earlier prereleases get no
backports.

## What to expect

The maintainers follow coordinated disclosure. The fix lands first. Then the
finding is recorded in the [security review](docs/security-review.md), with
credit to the reporter if they want it.

ts0 has had agent-run security reviews and no external audit. The
[security review](docs/security-review.md) records every finding with a
reproduction, what held, and what was not covered.

## Testing it yourself

The attack corpus and the seeded fuzzer are ordinary tests in
`packages/core/test` and run with `pnpm test`.
[Repeat the tests](docs/security-review.md#repeat-the-tests) gives the commands
for the corpus, longer fuzzer runs, and timing the fixed findings, and the
rules for probing a new area.

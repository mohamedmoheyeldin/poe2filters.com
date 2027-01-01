# Security policy

PoE2 Filters has no Path of Exile sign-in and never asks for your Path of Exile password or account.
The website, its API and the desktop app still matter, so security reports are very welcome.

## Reporting a vulnerability

**Please don't open a public issue.** Report it privately instead:

- GitHub: **Security → Report a vulnerability** on this repository (private advisory), or
- email **contact@poe2filters.com** with "Security" in the subject.

Include what you found, how to reproduce it, and what an attacker could do. You'll get an answer
within a few days. Please allow reasonable time to fix it before telling anyone else.

## Supported versions

| What | Supported |
|---|---|
| poe2filters.com | The live site. It is always the newest version. |
| Desktop app | The [latest release](https://github.com/mohamedmoheyeldin/poe2filters.com/releases/latest). Fixes ship as a new release, and the app updates itself. |
| Older app releases, including every Beta | Not supported. Please update first. |

## In scope

- poe2filters.com (website, editor and API)
- the PoE2 Filters desktop app and its update mechanism

## Out of scope

- Grinding Gear Games' services (report those to GGG), Cloudflare or GitHub themselves.
- Reports from automated scanners without a working example, and denial-of-service tests.
  Please don't run load or DoS tests against poe2filters.com.

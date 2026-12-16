<p align="center"><img src="docs/banner.svg" alt="owl-env-drift" width="100%"></p>

# owl-env-drift

[![CI](https://github.com/fsinama/owl-env-drift/actions/workflows/ci.yml/badge.svg)](https://github.com/fsinama/owl-env-drift/actions/workflows/ci.yml)

CLI that compares `.env.example` with a local `.env`, other environment files and the running process environment, and reports missing, empty, mistyped or misspelled variables without ever printing a value.

## Problem

`.env.example` drifts from the real environments one variable at a time: a key added last week is missing in staging, `DATABSE_URL` is one letter away from what the code reads, a port holds a word. The application then fails at runtime, far from the cause. owl-env-drift compares the files before deployment and names the key and the line.

## Quick start

```bash
npm install -g github:fsinama/owl-env-drift
owl-env-drift                                   # .env against .env.example
owl-env-drift .env .env.staging .env.production
owl-env-drift --process-env --format github     # in CI, against the job environment
```

## Example

`.env.example`:

```dotenv
APP_URL=https://app.example.com
APP_PORT=8080
# @type email
ADMIN_CONTACT=
SESSION_SECRET=change-me
DATABASE_URL=postgres://user:pass@localhost:5432/app
DB_POOL_SIZE=10

# @optional @type number
SAMPLE_RATE=0.25
```

`.env.staging`:

```dotenv
APP_URL=app.staging.example.com
APP_PORT=eighty
ADMIN_CONTACT=ops
SESSION_SECRET=change-me
DATABSE_URL=postgres://app:pw@db:5432/app
DB_POOL_SIZE=
LEGACY_FLAG=1
```

Output of `owl-env-drift .env.staging`:

```text
.env.staging
  1     error    APP_URL should be a url  [type-mismatch]
  2     error    APP_PORT should be an integer  [type-mismatch]
  3     error    ADMIN_CONTACT should be an email  [type-mismatch]
  4     warning  SESSION_SECRET still holds a placeholder value  [placeholder]
  5     error    DATABSE_URL looks like a typo of the missing DATABASE_URL  [possible-typo]
  6     error    DB_POOL_SIZE is empty  [empty]
  7     warning  LEGACY_FLAG is not in the reference  [extra]

1 target compared: 5 errors, 2 warnings
```

The exit code is `0` when there are no errors, `1` when drift is found, and `2` for usage errors.

## Architecture and configuration

```text
src/
  dotenv.ts   dotenv parser (export, quotes, multi-line values, annotations), type inference
  drift.ts    comparison, typo detection, text and GitHub output
  cli.ts      argument parsing and exit codes
```

There is no runtime dependency. Findings carry keys, types and line numbers only; values are never written to the output, in any format.

### Findings

| Code | Severity | Meaning |
| --- | --- | --- |
| `missing` | error | A required key of the reference is absent |
| `possible-typo` | error | An unknown key is within two edits of a missing key; replaces `missing` for that key |
| `empty` | error | The key is present but empty, while the reference has a value |
| `type-mismatch` | error | The value does not match the expected type |
| `invalid-line` | error | A line is not a `KEY=value` assignment |
| `placeholder` | warning | The value is still `change-me`, `todo`, `<...>`, `your-...` or similar |
| `duplicate` | warning | The key is defined more than once |
| `extra` | warning | The key is not in the reference; an error with `--strict` |

### Types and annotations

The expected type comes from the example value: `true` or `false` gives `boolean`, digits give `integer`, a decimal gives `number`, `scheme://...` gives `url`, `a@b.c` gives `email`; anything else is a `string` and is not checked. A comment on the lines directly above a key overrides it:

```dotenv
# @optional          the key may be absent or empty
# @type integer      string, integer, number, boolean, url or email
```

### Options

| Option | Effect |
| --- | --- |
| `-r, --reference <file>` | Reference file, default `.env.example` |
| `--process-env` | Also compare the environment of the process; unrelated variables are not reported |
| `-i, --ignore <key>` | Leave a key out; `VITE_*` matches a prefix; repeatable |
| `--strict` | Keys absent from the reference are errors |
| `-f, --format <kind>` | `text` (default), `json` or `github` |

### Library

```ts
import { compareText } from "owl-env-drift";

const result = compareText(exampleText, envText, ".env");
console.log(result.errorCount, result.findings);
```

### Development

```bash
npm install
npm run lint
npm test
```

## License

MIT, see [LICENSE](LICENSE).

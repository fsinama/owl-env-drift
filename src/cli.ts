import { existsSync, readFileSync } from "node:fs";
import { relative, resolve } from "node:path";
import { parseArgs } from "node:util";
import { parseEnv } from "./dotenv.ts";
import {
  compare,
  type DriftResult,
  formatGithub,
  formatText,
  fromEnvironment,
  VERSION,
} from "./drift.ts";

const HELP = `Usage: owl-env-drift [options] [target...]

Compares each target with the reference file. Default target: .env
Values are never printed.

Options:
  -r, --reference <file>  Reference file (default: .env.example)
      --process-env       Also check the environment of this process
  -i, --ignore <key>      Leave a key out; a trailing * matches a prefix (repeatable)
      --strict            Keys absent from the reference are errors
  -f, --format <kind>     text (default), json or github
  -h, --help
  -v, --version

Exit codes: 0 no errors, 1 drift found, 2 usage error.
`;

export interface CliIO {
  stdout: (text: string) => void;
  stderr: (text: string) => void;
  cwd: string;
  env: Record<string, string | undefined>;
}

const defaultIO: CliIO = {
  stdout: (t) => process.stdout.write(t),
  stderr: (t) => process.stderr.write(t),
  cwd: process.cwd(),
  env: process.env,
};

export function run(argv: string[], io: CliIO = defaultIO): number {
  let parsed: ReturnType<typeof parseArgs>;
  try {
    parsed = parseArgs({
      args: argv,
      allowPositionals: true,
      options: {
        reference: { type: "string", short: "r", default: ".env.example" },
        "process-env": { type: "boolean", default: false },
        ignore: { type: "string", short: "i", multiple: true },
        strict: { type: "boolean", default: false },
        format: { type: "string", short: "f", default: "text" },
        help: { type: "boolean", short: "h", default: false },
        version: { type: "boolean", short: "v", default: false },
      },
    });
  } catch (error) {
    io.stderr(`${(error as Error).message}\n`);
    return 2;
  }
  const { values, positionals } = parsed;
  if (values.version) {
    io.stdout(`${VERSION}\n`);
    return 0;
  }
  if (values.help) {
    io.stdout(HELP);
    return 0;
  }
  const kind = String(values.format);
  if (!["text", "json", "github"].includes(kind)) {
    io.stderr(`Unknown format '${kind}'\n`);
    return 2;
  }
  const referencePath = resolve(io.cwd, String(values.reference));
  if (!existsSync(referencePath)) {
    io.stderr(`Reference file '${values.reference}' not found\n`);
    return 2;
  }
  const targets = positionals.length || values["process-env"] ? positionals : [".env"];
  const absent = targets.filter((t) => !existsSync(resolve(io.cwd, t)));
  if (absent.length) {
    io.stderr(`Target not found: ${absent.join(", ")}\n`);
    return 2;
  }
  const reference = parseEnv(readFileSync(referencePath, "utf8"));
  if (reference.invalid.length) {
    io.stderr(
      `Reference file has invalid lines: ${reference.invalid.map((l) => l.line).join(", ")}\n`,
    );
    return 2;
  }
  const options = {
    strict: values.strict === true,
    ignore: (values.ignore as string[] | undefined) ?? [],
  };
  const results: DriftResult[] = targets.map((t) => {
    const path = resolve(io.cwd, t);
    return compare(
      reference,
      parseEnv(readFileSync(path, "utf8")),
      relative(io.cwd, path) || t,
      options,
    );
  });
  if (values["process-env"])
    results.push(
      compare(reference, fromEnvironment(io.env), "process environment", {
        ...options,
        allowExtra: true,
      }),
    );

  if (kind === "json") {
    const errorCount = results.reduce((n, r) => n + r.errorCount, 0);
    const warningCount = results.reduce((n, r) => n + r.warningCount, 0);
    io.stdout(`${JSON.stringify({ errorCount, warningCount, results }, null, 2)}\n`);
  } else io.stdout(kind === "github" ? formatGithub(results) : formatText(results));
  return results.some((r) => r.errorCount > 0) ? 1 : 0;
}

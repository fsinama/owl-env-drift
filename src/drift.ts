import { type EnvFile, inferType, matchesType, parseEnv, type ValueType } from "./dotenv.ts";

export const VERSION = "0.1.0";

export type Severity = "error" | "warning";

export interface Finding {
  code:
    | "missing"
    | "empty"
    | "type-mismatch"
    | "placeholder"
    | "possible-typo"
    | "extra"
    | "duplicate"
    | "invalid-line";
  severity: Severity;
  key?: string;
  line: number;
  message: string;
}

export interface DriftResult {
  target: string;
  findings: Finding[];
  errorCount: number;
  warningCount: number;
}

export interface DriftOptions {
  /** Report keys absent from the reference as errors instead of warnings. */
  strict?: boolean;
  /** Keys to leave out of the comparison; a trailing `*` matches a prefix. */
  ignore?: string[];
  /** Skip the `extra` check, for targets such as the process environment. */
  allowExtra?: boolean;
}

const PLACEHOLDER =
  /^(change[-_ ]?me|todo|tbd|xxx+|your[-_ ].*|<.*>|replace[-_ ]?me|example|secret|password)$/i;

function ignored(key: string, patterns: string[]): boolean {
  return patterns.some((p) => (p.endsWith("*") ? key.startsWith(p.slice(0, -1)) : p === key));
}

/** Levenshtein distance, stopping early once it exceeds `max`. */
export function distance(a: string, b: string, max = 2): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let previous = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const current = [i];
    let best = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      const value = Math.min(
        (previous[j] as number) + 1,
        (current[j - 1] as number) + 1,
        (previous[j - 1] as number) + cost,
      );
      current.push(value);
      best = Math.min(best, value);
    }
    if (best > max) return max + 1;
    previous = current;
  }
  return previous[b.length] as number;
}

/**
 * Compares a target against the reference. Values are never copied into the
 * findings: messages name keys, types and lines only.
 */
export function compare(
  reference: EnvFile,
  target: EnvFile,
  name: string,
  options: DriftOptions = {},
): DriftResult {
  const ignore = options.ignore ?? [];
  const findings: Finding[] = [];
  const add = (f: Finding) => findings.push(f);
  const targetKeys = new Map(target.entries.map((e) => [e.key, e]));
  const referenceKeys = new Set(reference.entries.map((e) => e.key));
  const missing: string[] = [];

  for (const invalid of target.invalid)
    add({
      code: "invalid-line",
      severity: "error",
      line: invalid.line,
      message: "line is not a KEY=value assignment",
    });
  for (const dup of target.duplicates) {
    if (!ignored(dup.key, ignore))
      add({
        code: "duplicate",
        severity: "warning",
        key: dup.key,
        line: dup.line,
        message: `${dup.key} is defined more than once; the last value wins`,
      });
  }

  for (const ref of reference.entries) {
    if (ignored(ref.key, ignore)) continue;
    const entry = targetKeys.get(ref.key);
    if (!entry) {
      if (!ref.optional) missing.push(ref.key);
      continue;
    }
    const type: ValueType = ref.declaredType ?? inferType(ref.value);
    if (entry.value === "") {
      if (!ref.optional && ref.value !== "")
        add({
          code: "empty",
          severity: "error",
          key: ref.key,
          line: entry.line,
          message: `${ref.key} is empty`,
        });
      continue;
    }
    if (!matchesType(entry.value, type))
      add({
        code: "type-mismatch",
        severity: "error",
        key: ref.key,
        line: entry.line,
        message: `${ref.key} should be ${type === "integer" || type === "email" ? "an" : "a"} ${type}`,
      });
    else if (PLACEHOLDER.test(entry.value))
      add({
        code: "placeholder",
        severity: "warning",
        key: ref.key,
        line: entry.line,
        message: `${ref.key} still holds a placeholder value`,
      });
  }

  const typos = new Set<string>();
  for (const entry of target.entries) {
    if (referenceKeys.has(entry.key) || ignored(entry.key, ignore)) continue;
    const near = missing.find(
      (key) => !typos.has(key) && distance(entry.key.toUpperCase(), key.toUpperCase()) <= 2,
    );
    if (near) {
      typos.add(near);
      add({
        code: "possible-typo",
        severity: "error",
        key: entry.key,
        line: entry.line,
        message: `${entry.key} looks like a typo of the missing ${near}`,
      });
    } else if (!options.allowExtra) {
      add({
        code: "extra",
        severity: options.strict ? "error" : "warning",
        key: entry.key,
        line: entry.line,
        message: `${entry.key} is not in the reference`,
      });
    }
  }
  for (const key of missing) {
    if (!typos.has(key))
      add({ code: "missing", severity: "error", key, line: 0, message: `${key} is missing` });
  }

  findings.sort((a, b) => a.line - b.line || (a.key ?? "").localeCompare(b.key ?? ""));
  const errorCount = findings.filter((f) => f.severity === "error").length;
  return { target: name, findings, errorCount, warningCount: findings.length - errorCount };
}

export function compareText(
  reference: string,
  target: string,
  name: string,
  options: DriftOptions = {},
): DriftResult {
  return compare(parseEnv(reference), parseEnv(target), name, options);
}

/** Builds a target from a process environment, keeping only keys that exist in the reference. */
export function fromEnvironment(env: Record<string, string | undefined>): EnvFile {
  const entries = Object.entries(env)
    .filter((pair): pair is [string, string] => pair[1] !== undefined)
    .map(([key, value]) => ({ key, value, line: 0, optional: false }));
  return { entries, duplicates: [], invalid: [] };
}

export function formatText(results: DriftResult[]): string {
  const out: string[] = [];
  for (const result of results) {
    if (!result.findings.length) continue;
    out.push(result.target);
    for (const f of result.findings)
      out.push(
        `  ${(f.line ? String(f.line) : "-").padEnd(6)}${f.severity.padEnd(9)}${f.message}  [${f.code}]`,
      );
    out.push("");
  }
  const errors = results.reduce((n, r) => n + r.errorCount, 0);
  const warnings = results.reduce((n, r) => n + r.warningCount, 0);
  const targets = `${results.length} target${results.length === 1 ? "" : "s"} compared`;
  out.push(
    errors + warnings === 0
      ? `${targets}, no drift found`
      : `${targets}: ${errors} error${errors === 1 ? "" : "s"}, ${warnings} warning${warnings === 1 ? "" : "s"}`,
  );
  return `${out.join("\n")}\n`;
}

export function formatGithub(results: DriftResult[]): string {
  const esc = (s: string) => s.replace(/%/g, "%25").replace(/\r/g, "%0D").replace(/\n/g, "%0A");
  const lines = results.flatMap((r) =>
    r.findings.map(
      (f) =>
        `::${f.severity} file=${esc(r.target).replace(/,/g, "%2C")}${f.line ? `,line=${f.line}` : ""},title=${f.code}::${esc(f.message)}`,
    ),
  );
  return lines.length ? `${lines.join("\n")}\n` : "";
}

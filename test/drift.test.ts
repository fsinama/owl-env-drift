import assert from "node:assert/strict";
import { dirname, join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { run } from "../src/cli.ts";
import { compareText, distance } from "../src/drift.ts";

const fixtures = join(dirname(fileURLToPath(import.meta.url)), "fixtures");

function cli(argv: string[], env: Record<string, string> = {}) {
  let stdout = "";
  let stderr = "";
  const code = run(argv, {
    stdout: (t) => {
      stdout += t;
    },
    stderr: (t) => {
      stderr += t;
    },
    cwd: fixtures,
    env,
  });
  return { code, stdout, stderr };
}

describe("compare", () => {
  const codes = (ref: string, target: string, options = {}) =>
    compareText(ref, target, "t", options).findings.map((f) => `${f.code}:${f.key}`);

  it("finds missing, empty and optional keys", () => {
    assert.deepEqual(codes("A=1\nB=x\n# @optional\nC=1\nD=\n", "B=\nD=\n"), [
      "missing:A",
      "empty:B",
    ]);
  });

  it("pairs an unknown key with the missing key it resembles", () => {
    assert.deepEqual(
      codes(
        "DATABASE_URL=postgres://h/db\nREDIS_URL=redis://h\n",
        "DATABSE_URL=postgres://h/db\nOTHER=1\n",
      ),
      ["missing:REDIS_URL", "possible-typo:DATABSE_URL", "extra:OTHER"],
    );
    assert.equal(distance("DATABSE_URL", "DATABASE_URL"), 1);
    assert.equal(distance("APP", "APPLICATION"), 3);
  });

  it("honours strict, ignore and allowExtra", () => {
    const ref = "A=1\n";
    assert.equal(compareText(ref, "A=1\nX=1\n", "t").errorCount, 0);
    assert.equal(compareText(ref, "A=1\nX=1\n", "t", { strict: true }).errorCount, 1);
    assert.deepEqual(codes(ref, "A=1\nX=1\nVITE_A=1\n", { ignore: ["X", "VITE_*"] }), []);
    assert.deepEqual(codes(ref, "A=1\nX=1\n", { allowExtra: true }), []);
    assert.deepEqual(codes("A=1\nB=1\n", "", { ignore: ["B"] }), ["missing:A"]);
  });

  it("never copies a value into a finding", () => {
    const result = compareText("TOKEN=abc\nPORT=1\n", "TOKEN=change-me\nPORT=s3cr3t-value\n", "t");
    assert.doesNotMatch(JSON.stringify(result), /s3cr3t-value|change-me/);
    assert.deepEqual(
      result.findings.map((f) => f.code),
      ["placeholder", "type-mismatch"],
    );
  });
});

describe("cli", () => {
  it("exits 0 when the default target matches the reference", () => {
    const r = cli([]);
    assert.equal(r.code, 0, r.stderr);
    assert.equal(r.stdout, "1 target compared, no drift found\n");
  });

  it("reports the drift of a staging file", () => {
    const r = cli([".env", ".env.staging"]);
    assert.equal(r.code, 1);
    assert.equal(
      r.stdout,
      [
        ".env.staging",
        "  1     error    APP_URL should be a url  [type-mismatch]",
        "  2     error    APP_PORT should be an integer  [type-mismatch]",
        "  4     error    ADMIN_CONTACT should be an email  [type-mismatch]",
        "  5     warning  SESSION_SECRET still holds a placeholder value  [placeholder]",
        "  6     error    DATABSE_URL looks like a typo of the missing DATABASE_URL  [possible-typo]",
        "  7     error    DB_POOL_SIZE is empty  [empty]",
        "  8     warning  DB_POOL_SIZE is defined more than once; the last value wins  [duplicate]",
        "  9     warning  LEGACY_FLAG is not in the reference  [extra]",
        "  10    error    line is not a KEY=value assignment  [invalid-line]",
        "  11    error    SAMPLE_RATE should be a number  [type-mismatch]",
        "",
        "2 targets compared: 7 errors, 3 warnings",
        "",
      ].join("\n"),
    );
  });

  it("checks the process environment without flagging unrelated variables", () => {
    const r = cli(["--process-env", "-f", "json"], {
      APP_URL: "https://x.example",
      APP_PORT: "abc",
      PATH: "/bin",
    });
    const json = JSON.parse(r.stdout);
    assert.equal(json.results.length, 1);
    assert.equal(json.results[0].target, "process environment");
    assert.deepEqual(
      json.results[0].findings
        .map((f: { code: string; key: string }) => `${f.key}:${f.code}`)
        .sort(),
      [
        "ADMIN_CONTACT:missing",
        "APP_DEBUG:missing",
        "APP_PORT:type-mismatch",
        "DATABASE_URL:missing",
        "DB_POOL_SIZE:missing",
        "SESSION_SECRET:missing",
      ],
    );
  });

  it("prints GitHub annotations", () => {
    const r = cli(["-f", "github", ".env.staging"]);
    assert.match(
      r.stdout,
      /^::error file=\.env\.staging,line=1,title=type-mismatch::APP_URL should be a url\n/,
    );
    assert.match(
      cli(["-f", "github", "-r", ".env", ".env.example"]).stdout,
      /^::error file=\.env\.example,line=6,title=empty::ADMIN_CONTACT is empty\n/,
    );
  });

  it("returns usage errors", () => {
    assert.equal(cli(["-r", "nope"]).code, 2);
    assert.equal(cli(["missing.env"]).code, 2);
    assert.equal(cli(["-f", "xml"]).code, 2);
    assert.equal(cli(["-r", ".env.staging", ".env"]).code, 2);
  });
});

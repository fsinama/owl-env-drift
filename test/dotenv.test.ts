import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { inferType, matchesType, parseEnv } from "../src/dotenv.ts";

describe("parseEnv", () => {
  it("reads assignments, quotes, comments and annotations", () => {
    const file = parseEnv(
      [
        "\uFEFF# header",
        "export A = 1",
        "B='single # kept'",
        'C="line\\none" # trailing',
        "D=plain # comment",
        "E=",
        "# @optional @type url",
        "F=https://x.example",
        'G="multi',
        'line"',
        "H=a=b",
      ].join("\r\n"),
    );
    assert.deepEqual(
      file.entries.map((e) => [e.key, e.value, e.line]),
      [
        ["A", "1", 2],
        ["B", "single # kept", 3],
        ["C", "line\none", 4],
        ["D", "plain", 5],
        ["E", "", 6],
        ["F", "https://x.example", 8],
        ["G", "multi\nline", 9],
        ["H", "a=b", 11],
      ],
    );
    const f = file.entries[5];
    assert.equal(f?.optional, true);
    assert.equal(f?.declaredType, "url");
    assert.equal(file.entries[6]?.optional, false);
  });

  it("collects duplicates and invalid lines", () => {
    const file = parseEnv("A=1\nnot an assignment\nA=2\n1BAD=x\n");
    assert.deepEqual(file.duplicates, [{ key: "A", line: 3 }]);
    assert.deepEqual(
      file.invalid.map((l) => l.line),
      [2, 4],
    );
    assert.equal(file.entries[0]?.value, "2");
  });
});

describe("types", () => {
  it("infers a type from an example value", () => {
    assert.deepEqual(
      ["true", "8080", "0.25", "postgres://u@h/db", "a@b.co", "hello", ""].map(inferType),
      ["boolean", "integer", "number", "url", "email", "string", "string"],
    );
  });

  it("checks values against a type", () => {
    assert.equal(matchesType("yes", "boolean"), true);
    assert.equal(matchesType("maybe", "boolean"), false);
    assert.equal(matchesType("8080", "integer"), true);
    assert.equal(matchesType("80.5", "integer"), false);
    assert.equal(matchesType("1e3", "number"), true);
    assert.equal(matchesType("app.example.com", "url"), false);
    assert.equal(matchesType("ops", "email"), false);
    assert.equal(matchesType("anything", "string"), true);
  });
});

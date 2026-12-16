export type ValueType = "string" | "integer" | "number" | "boolean" | "url" | "email";

export interface EnvEntry {
  key: string;
  value: string;
  line: number;
  /** From `# @optional` on the lines above the entry. */
  optional: boolean;
  /** From `# @type <name>` on the lines above the entry. */
  declaredType?: ValueType;
}

export interface EnvFile {
  entries: EnvEntry[];
  /** Keys defined more than once, with the line of each repeat. */
  duplicates: Array<{ key: string; line: number }>;
  /** Lines that are neither blank, comment nor assignment. */
  invalid: Array<{ line: number; text: string }>;
}

const TYPES: ValueType[] = ["string", "integer", "number", "boolean", "url", "email"];
const ASSIGNMENT = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_.-]*)\s*=\s*(.*)$/;

function unquote(raw: string, lines: string[], index: { i: number }): string {
  const quote = raw[0];
  if (quote !== '"' && quote !== "'" && quote !== "`") return raw.replace(/\s+#.*$/, "").trim();
  let body = raw.slice(1);
  for (;;) {
    let end = -1;
    for (let i = 0; i < body.length; i++) {
      if (body[i] === "\\" && quote === '"') i++;
      else if (body[i] === quote) {
        end = i;
        break;
      }
    }
    if (end !== -1) {
      body = body.slice(0, end);
      break;
    }
    if (index.i + 1 >= lines.length) break;
    index.i++;
    body += `\n${lines[index.i]}`;
  }
  return quote === '"' ? body.replace(/\\n/g, "\n").replace(/\\(["\\$])/g, "$1") : body;
}

/** Parses dotenv text: comments, `export`, quotes, multi-line quoted values and annotations. */
export function parseEnv(text: string): EnvFile {
  const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/);
  const file: EnvFile = { entries: [], duplicates: [], invalid: [] };
  const seen = new Map<string, EnvEntry>();
  let optional = false;
  let declaredType: ValueType | undefined;
  const index = { i: 0 };
  for (; index.i < lines.length; index.i++) {
    const raw = lines[index.i] as string;
    const line = index.i + 1;
    const trimmed = raw.trim();
    if (!trimmed) {
      optional = false;
      declaredType = undefined;
      continue;
    }
    if (trimmed.startsWith("#")) {
      if (/@optional\b/.test(trimmed)) optional = true;
      const type = /@type\s+(\w+)/.exec(trimmed)?.[1] as ValueType | undefined;
      if (type && TYPES.includes(type)) declaredType = type;
      continue;
    }
    const match = ASSIGNMENT.exec(raw);
    if (!match) {
      file.invalid.push({ line, text: trimmed.slice(0, 40) });
      continue;
    }
    const entry: EnvEntry = {
      key: match[1] as string,
      value: unquote((match[2] as string).trim(), lines, index),
      line,
      optional,
    };
    if (declaredType) entry.declaredType = declaredType;
    optional = false;
    declaredType = undefined;
    const previous = seen.get(entry.key);
    if (previous) {
      file.duplicates.push({ key: entry.key, line });
      Object.assign(previous, { value: entry.value });
    } else {
      seen.set(entry.key, entry);
      file.entries.push(entry);
    }
  }
  return file;
}

/** Type suggested by an example value; `string` when nothing more precise is certain. */
export function inferType(value: string): ValueType {
  if (/^(true|false)$/i.test(value)) return "boolean";
  if (/^-?\d+$/.test(value)) return "integer";
  if (/^-?\d+\.\d+$/.test(value)) return "number";
  if (/^[a-z][a-z0-9+.-]*:\/\/\S+$/i.test(value)) return "url";
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) return "email";
  return "string";
}

export function matchesType(value: string, type: ValueType): boolean {
  switch (type) {
    case "boolean":
      return /^(true|false|1|0|yes|no|on|off)$/i.test(value);
    case "integer":
      return /^-?\d+$/.test(value);
    case "number":
      return value.trim() !== "" && Number.isFinite(Number(value));
    case "url":
      return /^[a-z][a-z0-9+.-]*:\/\/\S+$/i.test(value) && URL.canParse(value);
    case "email":
      return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
    default:
      return true;
  }
}

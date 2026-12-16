export { type CliIO, run } from "./cli.ts";
export {
  type EnvEntry,
  type EnvFile,
  inferType,
  matchesType,
  parseEnv,
  type ValueType,
} from "./dotenv.ts";
export {
  compare,
  compareText,
  type DriftOptions,
  type DriftResult,
  distance,
  type Finding,
  formatGithub,
  formatText,
  fromEnvironment,
  type Severity,
  VERSION,
} from "./drift.ts";

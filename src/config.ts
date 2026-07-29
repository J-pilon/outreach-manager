import { existsSync } from "node:fs";
import { resolve } from "node:path";

/**
 * Loads a local .env file (if present) without adding a dotenv dependency.
 * Uses Node's built-in loader (Node >= 20.12). Existing env vars win.
 */
function loadDotEnv(): void {
  const envPath = resolve(process.cwd(), ".env");
  if (!existsSync(envPath)) return;
  try {
    // process.loadEnvFile is available on Node 20.12+/22+/24+.
    (process as unknown as { loadEnvFile?: (p: string) => void }).loadEnvFile?.(envPath);
  } catch {
    // Non-fatal: fall back to whatever is already in the environment.
  }
}

export interface Config {
  /** Storage backend in use. Only "xlsx" is implemented; "google-sheets" is reserved/deferred. */
  backend: "xlsx" | "google-sheets";
  /** Absolute path to the local workbook. */
  workbookPath: string;
  /** Directory where pre-write backups are written. */
  backupDir: string;
  /** Model the research agent uses. */
  model: string;
  /** Max agent turns before the research loop is cut off. */
  maxTurns: number;
}

export function loadConfig(): Config {
  loadDotEnv();

  const workbookPath = resolve(process.cwd(), process.env.WORKBOOK_PATH ?? "./outreach.xlsx");
  const backupDir = resolve(process.cwd(), process.env.BACKUP_DIR ?? "./backups");
  const model = process.env.OUTREACH_MODEL ?? "claude-sonnet-4-6";
  const maxTurns = Number.parseInt(process.env.MAX_TURNS ?? "24", 10) || 24;

  return {
    backend: "xlsx",
    workbookPath,
    backupDir,
    model,
    maxTurns,
  };
}

/** Canonical tab names. The store resolves these by name; values are mapped by header. */
export const SHEETS = {
  queue: "Research Queue",
  contacts: "Contacts",
  outreachLog: "Outreach Log",
} as const;

export const REVIEW_STATUS = "Needs Review";
export const QUEUE_STATUS_READY = "Ready";
export const QUEUE_STATUS_REVIEW = "Review";

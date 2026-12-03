import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { isAbsolute, join, resolve } from "node:path";

import { ARCHITECTURE_LINT_DEFAULTS } from "./mermaid/lint.js";

export interface DatabaseConfig {
  kind: "postgres";
  host: string;
  port: number;
  database: string;
  user: string;
  /** Resolved password: an inline value, or the trimmed contents of passwordFile. */
  password: string;
  /** Absolute path of the password file when one was configured. */
  passwordFile?: string;
  ssl: boolean;
  schemas: string[];
  /** Include views and materialized views in catalog listings (default false). */
  includeViews: boolean;
  /** Relations to hide from listings and ER (PostGIS internals by default). */
  excludeTables: string[];
  statementTimeoutMs: number;
  maxRows: number;
}

export interface DocsConfig {
  /** Directory that receives .mmd / .png / .svg and the README index. */
  dir: string;
  theme: string;
  backgroundColor: string;
}

export interface DrawioConfig {
  /** MCP endpoint of the shared draw.io server. */
  url: string;
  /** Editor URL a human opens to connect a document. */
  editorUrl: string;
}

export interface ArchConfig {
  /** Upper bound on files visited while scanning a repository. */
  maxFiles: number;
}

export interface BrainConfig {
  /** Best-effort sync with lv24-brain; never blocks diagram work. */
  enabled: boolean;
  /** Project id; when omitted brain resolves it from the working directory. */
  project?: string;
  /** Override the brain binary (default: $LV24_DIAGRAM_BRAIN_BIN or `brain`). */
  binary?: string;
}

export interface LintArchitectureConfig {
  /** Recommended node budget for architecture diagrams (the hard limit is double). */
  maxNodes: number;
  /** Recommended graph depth (longest path in edges) for architecture diagrams. */
  maxDepth: number;
  /** Require a "Легенда" subgraph/node in architecture diagrams (reported as a warning). */
  requireLegend: boolean;
}

export interface LintConfig {
  /** Per-kind lint budgets; the non-architecture budget stays at the built-in defaults. */
  architecture: LintArchitectureConfig;
}

export interface DiagramConfig {
  docs: DocsConfig;
  database?: DatabaseConfig;
  drawio: DrawioConfig;
  arch: ArchConfig;
  brain: BrainConfig;
  /** Lint budgets; loadConfig always fills this, but hand-built configs may omit it. */
  lint?: LintConfig;
  /** Absolute path of the config file that was loaded, when any. */
  sourcePath?: string;
}

export class ConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ConfigError";
  }
}

const LINT_DEFAULTS: LintConfig = {
  architecture: {
    maxNodes: ARCHITECTURE_LINT_DEFAULTS.maxNodes,
    maxDepth: ARCHITECTURE_LINT_DEFAULTS.maxDepth,
    requireLegend: ARCHITECTURE_LINT_DEFAULTS.requireLegend,
  },
};

const DEFAULTS: Omit<DiagramConfig, "sourcePath"> = {
  docs: { dir: "docs/architecture", theme: "default", backgroundColor: "#ffffff" },
  drawio: { url: "http://127.0.0.1:3214/mcp", editorUrl: "http://127.0.0.1:3214/" },
  arch: { maxFiles: 4000 },
  brain: { enabled: true },
  lint: LINT_DEFAULTS,
};

const ENV_PATTERN = /\$\{([A-Za-z_][A-Za-z0-9_]*)\}/g;

/** Replaces ${VAR} with the environment value and fails loudly when it is missing. */
export function interpolateEnv(value: string, env: NodeJS.ProcessEnv = process.env): string {
  return value.replace(ENV_PATTERN, (_match, name: string) => {
    const resolved = env[name];
    if (resolved === undefined || resolved === "") {
      throw new ConfigError(
        `Environment variable ${name} is required by diagram.config.json but is not set.`,
      );
    }
    return resolved;
  });
}

function interpolateDeep(input: unknown, env: NodeJS.ProcessEnv): unknown {
  if (typeof input === "string") return interpolateEnv(input, env);
  if (Array.isArray(input)) return input.map((item) => interpolateDeep(item, env));
  if (input && typeof input === "object") {
    const result: Record<string, unknown> = {};
    for (const [key, raw] of Object.entries(input as Record<string, unknown>)) {
      result[key] = interpolateDeep(raw, env);
    }
    return result;
  }
  return input;
}

function asRecord(value: unknown, path: string): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new ConfigError(`${path} must be an object`);
  }
  return value as Record<string, unknown>;
}

function asString(value: unknown, path: string, fallback: string): string {
  if (value === undefined) return fallback;
  if (typeof value !== "string" || value.trim() === "") {
    throw new ConfigError(`${path} must be a non-empty string`);
  }
  return value;
}

function asOptionalString(value: unknown, path: string): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== "string" || value.trim() === "") {
    throw new ConfigError(`${path} must be a non-empty string`);
  }
  return value;
}

function asNumber(value: unknown, path: string, fallback: number): number {
  if (value === undefined) return fallback;
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new ConfigError(`${path} must be a number`);
  }
  return value;
}

function asBoolean(value: unknown, path: string, fallback: boolean): boolean {
  if (value === undefined) return fallback;
  if (typeof value !== "boolean") throw new ConfigError(`${path} must be a boolean`);
  return value;
}

function asPositiveInteger(value: unknown, path: string, fallback: number): number {
  const value_ = asNumber(value, path, fallback);
  if (!Number.isInteger(value_) || value_ <= 0) {
    throw new ConfigError(`${path} must be a positive integer`);
  }
  return value_;
}

function asStringArray(value: unknown, path: string, fallback: string[]): string[] {
  if (value === undefined) return fallback;
  if (!Array.isArray(value) || value.length === 0 || value.some((item) => typeof item !== "string")) {
    throw new ConfigError(`${path} must be a non-empty array of strings`);
  }
  return value as string[];
}

function asStringArrayAllowEmpty(value: unknown, path: string, fallback: string[]): string[] {
  if (value === undefined) return fallback;
  if (!Array.isArray(value) || value.some((item) => typeof item !== "string")) {
    throw new ConfigError(`${path} must be an array of strings`);
  }
  return value as string[];
}

function parseDatabase(raw: unknown): DatabaseConfig | undefined {
  if (raw === undefined || raw === null) return undefined;
  const value = asRecord(raw, "database");
  const kind = asString(value.kind, "database.kind", "postgres");
  if (kind !== "postgres") {
    throw new ConfigError(`database.kind "${kind}" is not supported yet (only postgres)`);
  }
  const port = asNumber(value.port, "database.port", 5432);
  if (!Number.isInteger(port) || port <= 0 || port > 65535) {
    throw new ConfigError("database.port must be an integer between 1 and 65535");
  }
  const passwordFile = asOptionalString(value.passwordFile, "database.passwordFile");
  return {
    kind,
    host: asString(value.host, "database.host", "127.0.0.1"),
    port,
    database: asString(value.database, "database.database", ""),
    user: asString(value.user, "database.user", ""),
    password: asString(value.password, "database.password", ""),
    ...(passwordFile ? { passwordFile } : {}),
    ssl: asBoolean(value.ssl, "database.ssl", false),
    schemas: asStringArray(value.schemas, "database.schemas", ["public"]),
    includeViews: asBoolean(value.includeViews, "database.includeViews", false),
    excludeTables: asStringArrayAllowEmpty(
      value.excludeTables,
      "database.excludeTables",
      ["spatial_ref_sys"],
    ),
    statementTimeoutMs: asNumber(value.statementTimeoutMs, "database.statementTimeoutMs", 15_000),
    maxRows: asNumber(value.maxRows, "database.maxRows", 500),
  };
}

function parseLint(raw: unknown): LintConfig {
  if (raw === undefined || raw === null) return LINT_DEFAULTS;
  const value = asRecord(raw, "lint");
  const architecture = asRecord(value.architecture ?? {}, "lint.architecture");
  return {
    architecture: {
      maxNodes: asPositiveInteger(
        architecture.maxNodes,
        "lint.architecture.maxNodes",
        LINT_DEFAULTS.architecture.maxNodes,
      ),
      maxDepth: asPositiveInteger(
        architecture.maxDepth,
        "lint.architecture.maxDepth",
        LINT_DEFAULTS.architecture.maxDepth,
      ),
      requireLegend: asBoolean(
        architecture.requireLegend,
        "lint.architecture.requireLegend",
        LINT_DEFAULTS.architecture.requireLegend,
      ),
    },
  };
}

function mergeConfig(raw: unknown, sourcePath?: string): DiagramConfig {
  const root = raw === undefined ? {} : asRecord(raw, "config");
  const docs = asRecord(root.docs ?? {}, "docs");
  const drawio = asRecord(root.drawio ?? {}, "drawio");
  const arch = asRecord(root.arch ?? {}, "arch");
  const brain = asRecord(root.brain ?? {}, "brain");

  const config: DiagramConfig = {
    docs: {
      dir: asString(docs.dir, "docs.dir", DEFAULTS.docs.dir),
      theme: asString(docs.theme, "docs.theme", DEFAULTS.docs.theme),
      backgroundColor: asString(
        docs.backgroundColor,
        "docs.backgroundColor",
        DEFAULTS.docs.backgroundColor,
      ),
    },
    drawio: {
      url: asString(drawio.url, "drawio.url", DEFAULTS.drawio.url),
      editorUrl: asString(drawio.editorUrl, "drawio.editorUrl", DEFAULTS.drawio.editorUrl),
    },
    arch: {
      maxFiles: asNumber(arch.maxFiles, "arch.maxFiles", DEFAULTS.arch.maxFiles),
    },
    brain: {
      enabled: asBoolean(brain.enabled, "brain.enabled", true),
      ...(typeof brain.project === "string" && brain.project.trim() !== ""
        ? { project: brain.project }
        : {}),
      ...(typeof brain.binary === "string" && brain.binary.trim() !== ""
        ? { binary: brain.binary }
        : {}),
    },
    lint: parseLint(root.lint),
  };

  const database = parseDatabase(root.database);
  if (database) config.database = database;
  if (sourcePath) config.sourcePath = sourcePath;
  return config;
}

export interface LoadConfigOptions {
  /** Explicit config path; skips discovery. */
  path?: string;
  /** Directory the relative docs dir and config discovery start from. */
  cwd?: string;
  env?: NodeJS.ProcessEnv;
}

/** Discovery order: explicit path, $DIAGRAM_CONFIG, ./diagram.config.json, ~/.config/lv24-diagram/config.json. */
export function discoverConfigPath(options: LoadConfigOptions = {}): string | undefined {
  const env = options.env ?? process.env;
  const cwd = options.cwd ?? process.cwd();
  if (options.path) return resolve(cwd, options.path);
  const fromEnv = env.DIAGRAM_CONFIG;
  if (fromEnv) return resolve(cwd, fromEnv);
  const local = join(cwd, "diagram.config.json");
  if (existsSync(local)) return local;
  const user = join(homedir(), ".config", "lv24-diagram", "config.json");
  if (existsSync(user)) return user;
  return undefined;
}

export async function loadConfig(options: LoadConfigOptions = {}): Promise<DiagramConfig> {
  const env = options.env ?? process.env;
  const path = discoverConfigPath(options);
  if (!path) return mergeConfig(undefined);
  if (!existsSync(path)) {
    throw new ConfigError(`Config file not found: ${path}`);
  }
  let parsed: unknown;
  try {
    const raw = await readFile(path, "utf8");
    parsed = JSON.parse(raw.replace(/^\uFEFF/, ""));
  } catch (error) {
    throw new ConfigError(
      `Cannot read ${path}: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  const parsedConfig = mergeConfig(interpolateDeep(parsed, env), path);
  return applyPasswordFile(parsedConfig, options.cwd ?? process.cwd());
}

/**
 * Resolves a configured password file against the config directory, so a relative path works from
 * any working directory. Falls back to cwd when the config was not loaded from a file.
 */
export function resolvePasswordFile(
  configPath: string | undefined,
  file: string,
  cwd = process.cwd(),
): string {
  if (isAbsolute(file)) return resolve(file);
  const base = configPath ? resolve(configPath, "..") : resolve(cwd);
  return resolve(base, file);
}

/**
 * Reads `database.passwordFile`, trims it and stores the value in `database.password`.
 * The file always wins over an inline password. Errors name the path and never echo contents.
 */
export async function applyPasswordFile(
  config: DiagramConfig,
  cwd = process.cwd(),
): Promise<DiagramConfig> {
  const database = config.database;
  if (!database?.passwordFile) return config;
  const path = resolvePasswordFile(config.sourcePath, database.passwordFile, cwd);
  let raw: string;
  try {
    raw = await readFile(path, "utf8");
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === "ENOENT") {
      throw new ConfigError(`database.passwordFile not found: ${path}`);
    }
    throw new ConfigError(`Cannot read database.passwordFile ${path} (${code ?? "read error"})`);
  }
  const password = raw.trim();
  if (password === "") {
    throw new ConfigError(`database.passwordFile is empty: ${path}`);
  }
  return { ...config, database: { ...database, password, passwordFile: path } };
}

/** Resolves the docs directory against the config location, so tools work from any cwd. */
export function resolveDocsDir(config: DiagramConfig, cwd = process.cwd()): string {
  const base = config.sourcePath ? resolve(config.sourcePath, "..") : cwd;
  return isAbsolute(config.docs.dir) ? config.docs.dir : resolve(base, config.docs.dir);
}

export const CONFIG_TEMPLATE = {
  $schema: "https://raw.githubusercontent.com/LevapVeeskela/lv24-diagram/main/diagram.config.schema.json",
  docs: { dir: "docs/architecture", theme: "default", backgroundColor: "#ffffff" },
  drawio: { url: "http://127.0.0.1:3214/mcp", editorUrl: "http://127.0.0.1:3214/" },
  arch: { maxFiles: 4000 },
  brain: { enabled: true },
  database: {
    kind: "postgres",
    host: "127.0.0.1",
    port: 5432,
    database: "app",
    user: "readonly_user",
    password: "${DB_PASSWORD}",
    ssl: false,
    schemas: ["public"],
    includeViews: false,
    excludeTables: ["spatial_ref_sys"],
    statementTimeoutMs: 15000,
    maxRows: 500,
  },
};

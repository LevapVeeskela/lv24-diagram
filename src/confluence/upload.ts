// Confluence attachment upload — a human-run helper for external writes.
// Agents never call this: publishing to Confluence stays outside the MCP
// read-only surface (spec docs/plans/2026-12-03-c4-ppr-spec.md §B3).
// Uses only node:* built-ins — global fetch plus Blob from node:buffer.

import { Blob } from "node:buffer";
import { readFile } from "node:fs/promises";
import { basename } from "node:path";

import { errorMessage } from "../log.js";

export interface ConfluenceUploadOptions {
  baseUrl: string;
  pageId: string;
  token: string;
  authType: "bearer" | "basic";
  username?: string;
  filePath: string;
}

export interface ConfluenceUploadResult {
  id: string;
  name: string;
  updated: boolean;
}

/** HTTP-level failure; `status` is 0 when the request never got a response. */
export class ConfluenceUploadError extends Error {
  readonly status: number;
  readonly endpoint: string;
  readonly body: string;

  constructor(input: { status: number; endpoint: string; body: string }) {
    const detail = input.body.length > 0 ? `: ${input.body}` : "";
    super(`Confluence responded ${input.status} for ${input.endpoint}${detail}`);
    this.name = "ConfluenceUploadError";
    this.status = input.status;
    this.endpoint = input.endpoint;
    this.body = input.body;
  }
}

interface AttachmentEntry {
  id: string;
  title?: string;
}

interface AttachmentResponse {
  status: number;
  ok: boolean;
  entries: AttachmentEntry[];
  validList: boolean;
  body: string;
}

const ERROR_BODY_LIMIT = 500;

function authorizationHeader(opts: ConfluenceUploadOptions): string {
  if (opts.authType === "basic") {
    if (!opts.username || opts.username.length === 0) {
      throw new TypeError("authType 'basic' requires a username");
    }
    const credentials = Buffer.from(`${opts.username}:${opts.token}`, "utf8").toString("base64");
    return `Basic ${credentials}`;
  }
  return `Bearer ${opts.token}`;
}

function attachmentUrl(baseUrl: string, pageId: string): string {
  return `${baseUrl.replace(/\/+$/, "")}/rest/api/content/${encodeURIComponent(pageId)}/child/attachment`;
}

function trimBody(text: string): string {
  const compact = text.trim().replace(/\s+/g, " ");
  return compact.length > ERROR_BODY_LIMIT ? `${compact.slice(0, ERROR_BODY_LIMIT)}…` : compact;
}

// Response bodies come from the network: validate the shape instead of trusting it.
function toAttachmentEntries(payload: unknown): AttachmentEntry[] {
  if (typeof payload !== "object" || payload === null) return [];
  const results = (payload as { results?: unknown }).results;
  const items = Array.isArray(results) ? results : [payload];
  const entries: AttachmentEntry[] = [];
  for (const item of items) {
    if (typeof item !== "object" || item === null) continue;
    const id = (item as { id?: unknown }).id;
    const title = (item as { title?: unknown }).title;
    if (typeof id !== "string" || id.length === 0) continue;
    entries.push(typeof title === "string" ? { id, title } : { id });
  }
  return entries;
}

async function requestAttachments(url: string, init: RequestInit, token: string): Promise<AttachmentResponse> {
  const auth = new Headers(init.headers).get("authorization") ?? "";
  const redact = (value: string) => {
    for (const secret of [auth, auth.replace(/^(Bearer|Basic) /, ""), token]) {
      if (secret) value = value.replaceAll(secret, "[redacted]");
    }
    return value;
  };
  let response: Response;
  try {
    response = await fetch(url, { ...init, redirect: "error", signal: AbortSignal.timeout(30_000) });
  } catch (error) {
    throw new ConfluenceUploadError({ status: 0, endpoint: url, body: redact(errorMessage(error)) });
  }
  const raw = (await response.text()).trim();
  let payload: unknown = null;
  if (raw.length > 0) {
    try {
      payload = JSON.parse(raw) as unknown;
    } catch {
      payload = null; // non-JSON body (HTML error page); the trimmed text still reaches the error
    }
  }
  const validList = typeof payload === "object" && payload !== null && Array.isArray((payload as {results?:unknown}).results);
  return { status: response.status, ok: response.ok, entries: toAttachmentEntries(payload), validList,
    body: trimBody(redact(raw)) };
}

async function findExistingAttachment(
  opts: ConfluenceUploadOptions,
  name: string,
  authorization: string,
): Promise<AttachmentEntry | undefined> {
  const url = `${attachmentUrl(opts.baseUrl, opts.pageId)}?filename=${encodeURIComponent(name)}`;
  const response = await requestAttachments(url, { method: "GET", headers: { Authorization: authorization } }, opts.token);
  if (!response.ok) {
    throw new ConfluenceUploadError({ status: response.status, endpoint: url, body: response.body });
  }
  if (!response.validList) {
    throw new ConfluenceUploadError({ status: response.status, endpoint: url, body: "Expected attachment list; authentication may be required" });
  }
  const matches = response.entries.filter((entry) => entry.title === name);
  if (matches.length > 1) throw new ConfluenceUploadError({status:response.status,endpoint:url,body:"Ambiguous attachment name"});
  return matches[0];
}

async function uploadMultipart(
  endpoint: string,
  bytes: Buffer,
  name: string,
  authorization: string,
  token: string,
): Promise<AttachmentResponse> {
  const form = new FormData();
  form.append("file", new Blob([Uint8Array.from(bytes)]), name);
  const response = await requestAttachments(endpoint, {
    method: "POST",
    headers: { "X-Atlassian-Token": "nocheck", Authorization: authorization },
    body: form,
  }, token);
  if (!response.ok) {
    throw new ConfluenceUploadError({ status: response.status, endpoint, body: response.body });
  }
  return response;
}

/**
 * Upload a local file as an attachment of a Confluence page (human-run utility).
 *
 * When the page already has an attachment with the same file name (GET
 * `child/attachment?filename=`), the bytes go to `attachment/{id}/data` so
 * Confluence adds a new version; otherwise the file is created via
 * `child/attachment?allowDuplicated=true`.
 */
export async function uploadConfluenceAttachment(opts: ConfluenceUploadOptions): Promise<ConfluenceUploadResult> {
  const base = new URL(opts.baseUrl);
  if (base.protocol !== "https:" && !(base.protocol === "http:" && ["127.0.0.1", "localhost", "[::1]"].includes(base.hostname))) {
    throw new TypeError("Confluence URL must use HTTPS (loopback HTTP is allowed)");
  }
  if (base.username || base.password || base.search || base.hash) throw new TypeError("Confluence base URL must not include credentials, query or fragment");
  if (!opts.token.trim()) throw new TypeError("Confluence token is required");
  const authorization = authorizationHeader(opts);
  const bytes = await readFile(opts.filePath);
  const name = basename(opts.filePath);

  const existing = await findExistingAttachment(opts, name, authorization);
  const endpoint = existing
    ? `${attachmentUrl(opts.baseUrl, opts.pageId)}/${encodeURIComponent(existing.id)}/data`
    : `${attachmentUrl(opts.baseUrl, opts.pageId)}?allowDuplicated=true`;
  const response = await uploadMultipart(endpoint, bytes, name, authorization, opts.token);
  const uploaded = response.entries.find(entry=>entry.title===name);
  if (!uploaded || (existing && uploaded.id!==existing.id)) {
    throw new ConfluenceUploadError({status:response.status,endpoint,body:"Upload response did not confirm expected attachment; reconcile before retrying"});
  }
  return {
    id: uploaded.id,
    name,
    updated: existing !== undefined,
  };
}

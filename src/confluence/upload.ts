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
  if (!Array.isArray(results)) return [];
  const entries: AttachmentEntry[] = [];
  for (const item of results) {
    if (typeof item !== "object" || item === null) continue;
    const id = (item as { id?: unknown }).id;
    const title = (item as { title?: unknown }).title;
    if (typeof id !== "string" || id.length === 0) continue;
    entries.push(typeof title === "string" ? { id, title } : { id });
  }
  return entries;
}

async function requestAttachments(url: string, init: RequestInit): Promise<AttachmentResponse> {
  let response: Response;
  try {
    response = await fetch(url, init);
  } catch (error) {
    throw new ConfluenceUploadError({ status: 0, endpoint: url, body: errorMessage(error) });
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
  return { status: response.status, ok: response.ok, entries: toAttachmentEntries(payload), body: trimBody(raw) };
}

async function findExistingAttachment(
  opts: ConfluenceUploadOptions,
  name: string,
  authorization: string,
): Promise<AttachmentEntry | undefined> {
  const url = `${attachmentUrl(opts.baseUrl, opts.pageId)}?filename=${encodeURIComponent(name)}`;
  const response = await requestAttachments(url, { method: "GET", headers: { Authorization: authorization } });
  if (!response.ok) {
    throw new ConfluenceUploadError({ status: response.status, endpoint: url, body: response.body });
  }
  return response.entries.find((entry) => entry.title === name);
}

async function uploadMultipart(
  endpoint: string,
  bytes: Buffer,
  name: string,
  authorization: string,
): Promise<AttachmentResponse> {
  const form = new FormData();
  form.append("file", new Blob([Uint8Array.from(bytes)]), name);
  const response = await requestAttachments(endpoint, {
    method: "POST",
    headers: { "X-Atlassian-Token": "nocheck", Authorization: authorization },
    body: form,
  });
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
  const authorization = authorizationHeader(opts);
  const bytes = await readFile(opts.filePath);
  const name = basename(opts.filePath);

  const existing = await findExistingAttachment(opts, name, authorization);
  const endpoint = existing
    ? `${attachmentUrl(opts.baseUrl, opts.pageId)}/${existing.id}/data`
    : `${attachmentUrl(opts.baseUrl, opts.pageId)}?allowDuplicated=true`;
  const response = await uploadMultipart(endpoint, bytes, name, authorization);
  const uploaded = response.entries[0];
  return {
    id: uploaded?.id ?? existing?.id ?? name,
    name: uploaded?.title ?? existing?.title ?? name,
    updated: existing !== undefined,
  };
}

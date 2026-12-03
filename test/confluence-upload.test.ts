import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { ConfluenceUploadError, uploadConfluenceAttachment } from "../src/confluence/upload.js";

const BASE_URL = "https://wiki.example";
const PAGE_ID = "123456";
const TOKEN = "test-token";
const FILE_NAME = "payment.drawio";

interface FetchCall {
  url: string;
  init: RequestInit | undefined;
}

interface MockReply {
  status?: number;
  body: unknown;
}

// Replaces global fetch so tests never touch the network; returns the given JSON.
function installFetchMock(respond: (url: string, init: RequestInit | undefined, call: number) => MockReply): {
  calls: FetchCall[];
  restore: () => void;
} {
  const calls: FetchCall[] = [];
  const original = globalThis.fetch;
  globalThis.fetch = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const call = calls.length;
    calls.push({ url: String(input), init });
    const reply = respond(String(input), init, call);
    return new Response(JSON.stringify(reply.body), {
      status: reply.status ?? 200,
      headers: { "content-type": "application/json" },
    });
  };
  return {
    calls,
    restore: (): void => {
      globalThis.fetch = original;
    },
  };
}

function jsonHeaders(call: FetchCall | undefined): Record<string, string> {
  assert.ok(call, "request was sent");
  return { ...(call.init?.headers as Record<string, string> | undefined) };
}

function requestForm(call: FetchCall | undefined): FormData {
  assert.ok(call, "request was sent");
  assert.equal(call.init?.method, "POST");
  const body = call.init?.body;
  assert.ok(body instanceof FormData, "body is multipart FormData");
  return body;
}

async function withTempFile<T>(run: (filePath: string) => Promise<T>): Promise<T> {
  const dir = await mkdtemp(join(tmpdir(), "lv24-diagram-confluence-"));
  const filePath = join(dir, FILE_NAME);
  await writeFile(filePath, "<mxfile/>", "utf8");
  try {
    return await run(filePath);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

test("upload sends the bearer token and the child/attachment endpoint", async () => {
  await withTempFile(async (filePath) => {
    const mock = installFetchMock((_url, _init, call) =>
      call === 0
        ? { body: { results: [] } } // GET ?filename= — no attachment yet
        : { body: { results: [{ id: "att1", title: FILE_NAME }] } }, // POST create
    );
    try {
      const result = await uploadConfluenceAttachment({
        baseUrl: BASE_URL,
        pageId: PAGE_ID,
        token: TOKEN,
        authType: "bearer",
        filePath,
      });

      assert.equal(mock.calls.length, 2);
      assert.match(
        mock.calls[0]?.url ?? "",
        new RegExp(`/rest/api/content/${PAGE_ID}/child/attachment\\?filename=${FILE_NAME}$`),
      );
      const create = mock.calls[1];
      assert.equal(create?.url, `${BASE_URL}/rest/api/content/${PAGE_ID}/child/attachment?allowDuplicated=true`);
      const headers = jsonHeaders(create);
      assert.equal(headers["X-Atlassian-Token"], "nocheck");
      assert.equal(headers.Authorization, `Bearer ${TOKEN}`);
      const form = requestForm(create);
      const file = form.get("file");
      assert.ok(file instanceof File);
      assert.equal(file.name, FILE_NAME);
      assert.deepEqual(result, { id: "att1", name: FILE_NAME, updated: false });
    } finally {
      mock.restore();
    }
  });
});

test("upload uses basic auth when a username is given", async () => {
  await withTempFile(async (filePath) => {
    const mock = installFetchMock((_url, _init, call) =>
      call === 0
        ? { body: { results: [] } }
        : { body: { results: [{ id: "att2", title: FILE_NAME }] } },
    );
    try {
      const result = await uploadConfluenceAttachment({
        baseUrl: BASE_URL,
        pageId: PAGE_ID,
        token: TOKEN,
        authType: "basic",
        username: "svc-account",
        filePath,
      });

      const expected = `Basic ${Buffer.from(`svc-account:${TOKEN}`, "utf8").toString("base64")}`;
      assert.equal(jsonHeaders(mock.calls[1]).Authorization, expected);
      assert.deepEqual(result, { id: "att2", name: FILE_NAME, updated: false });
    } finally {
      mock.restore();
    }
  });
});

test("upload of an existing attachment posts the new version to attachment/{id}/data", async () => {
  await withTempFile(async (filePath) => {
    const mock = installFetchMock((_url, _init, call) =>
      call === 0
        ? { body: { results: [{ id: "att9", title: FILE_NAME }] } } // GET ?filename= — exists
        : { body: { results: [{ id: "att9", title: FILE_NAME, version: { number: 2 } }] } }, // POST /data
    );
    try {
      const result = await uploadConfluenceAttachment({
        baseUrl: BASE_URL,
        pageId: PAGE_ID,
        token: TOKEN,
        authType: "bearer",
        filePath,
      });

      assert.equal(mock.calls.length, 2);
      const update = mock.calls[1];
      assert.equal(update?.init?.method, "POST");
      assert.equal(update?.url, `${BASE_URL}/rest/api/content/${PAGE_ID}/child/attachment/att9/data`);
      const form = requestForm(update);
      assert.ok(form.get("file") instanceof File);
      assert.equal(jsonHeaders(update).Authorization, `Bearer ${TOKEN}`);
      assert.equal(result.updated, true);
      assert.equal(result.id, "att9");
      assert.equal(result.name, FILE_NAME);
    } finally {
      mock.restore();
    }
  });
});

test("cli confluence-upload refuses to run without CONFLUENCE_TOKEN before any request", async () => {
  await withTempFile(async (filePath) => {
    const child = spawn(
      process.execPath,
      [
        join(process.cwd(), "dist", "src", "cli.js"),
        "confluence-upload",
        "--page",
        PAGE_ID,
        "--base-url",
        "http://127.0.0.1:9", // unroutable: even a buggy run must not reach a real server
        "--file",
        filePath,
      ],
      { env: { ...process.env, CONFLUENCE_TOKEN: "" } },
    );
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk: Buffer) => {
      stdout += chunk.toString();
    });
    child.stderr.on("data", (chunk: Buffer) => {
      stderr += chunk.toString();
    });
    const code: number = await new Promise((resolveRun, rejectRun) => {
      child.on("error", rejectRun);
      child.on("close", (exitCode) => resolveRun(exitCode ?? -1));
    });

    assert.equal(code, 2);
    assert.match(stderr, /CONFLUENCE_TOKEN/);
    assert.equal(stdout, "");
  });
});

test("upload surfaces HTTP errors as typed errors with a trimmed body", async () => {
  await withTempFile(async (filePath) => {
    const mock = installFetchMock(() => ({ status: 403, body: "<html>403</html>" }));
    try {
      await assert.rejects(
        uploadConfluenceAttachment({
          baseUrl: BASE_URL,
          pageId: PAGE_ID,
          token: TOKEN,
          authType: "bearer",
          filePath,
        }),
        (error: unknown): error is ConfluenceUploadError => {
          assert.ok(error instanceof ConfluenceUploadError);
          assert.equal(error.status, 403);
          assert.match(error.endpoint, /\/child\/attachment\?filename=/);
          assert.match(error.body, /403/);
          return true;
        },
      );
    } finally {
      mock.restore();
    }
  });
});

test("OIDC login page with HTTP 200 never triggers a POST", async () => {
  await withTempFile(async (filePath) => {
    const original = globalThis.fetch;
    let requests=0;
    globalThis.fetch=async (_url, init)=>{
      requests++;
      assert.equal(init?.method,"GET");
      assert.equal(init?.redirect,"error");
      return new Response("<html>Login required</html>",{status:200,headers:{"content-type":"text/html"}});
    };
    try {
      await assert.rejects(uploadConfluenceAttachment({baseUrl:BASE_URL,pageId:PAGE_ID,token:TOKEN,authType:"bearer",filePath}), /Expected attachment list/);
      assert.equal(requests,1);
    } finally {globalThis.fetch=original;}
  });
});
test("unconfirmed upload fails instead of inventing an attachment ID", async () => {
  await withTempFile(async(filePath)=>{
    const mock=installFetchMock(()=>({body:{results:[]}}));
    try {
      await assert.rejects(uploadConfluenceAttachment({baseUrl:BASE_URL,pageId:PAGE_ID,token:TOKEN,authType:"bearer",filePath}), /did not confirm expected attachment/);
      assert.equal(mock.calls.length,2);
    } finally {mock.restore();}
  });
});
test("response echo of a token is redacted",async()=>{
  await withTempFile(async(filePath)=>{
    const mock=installFetchMock(()=>({status:403,body:{message:"denied "+TOKEN}}));
    try {
      await assert.rejects(uploadConfluenceAttachment({baseUrl:BASE_URL,pageId:PAGE_ID,token:TOKEN,authType:"bearer",filePath}),(error:unknown)=>{
        assert.ok(error instanceof ConfluenceUploadError);
        assert.ok(!error.message.includes(TOKEN));
        assert.match(error.body,/redacted/);
        return true;
      });
    } finally {mock.restore();}
  });
});

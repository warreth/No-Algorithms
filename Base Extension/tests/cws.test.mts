// Integration tests for scripts/publish-cws.mjs against a real local HTTP server.
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import {
  listZipEntries,
  publishToChromeWebStore,
  readAndValidateZip
} from "../scripts/publish-cws.mjs";

/** Build a valid uncompressed (store) ZIP archive for testing. */
function makeZip(files: Array<{ name: string; content: string }>): Buffer {
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;

  for (const file of files) {
    const nameBuf = Buffer.from(file.name, "utf8");
    const dataBuf = Buffer.from(file.content, "utf8");

    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4);
    localHeader.writeUInt16LE(0, 6);
    localHeader.writeUInt16LE(0, 8);
    localHeader.writeUInt16LE(0, 10);
    localHeader.writeUInt16LE(0, 12);
    localHeader.writeUInt32LE(0, 14);
    localHeader.writeUInt32LE(dataBuf.length, 18);
    localHeader.writeUInt32LE(dataBuf.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28);

    const localEntry = Buffer.concat([localHeader, nameBuf, dataBuf]);
    localParts.push(localEntry);

    const cdHeader = Buffer.alloc(46);
    cdHeader.writeUInt32LE(0x02014b50, 0);
    cdHeader.writeUInt16LE(20, 4);
    cdHeader.writeUInt16LE(20, 6);
    cdHeader.writeUInt16LE(0, 8);
    cdHeader.writeUInt16LE(0, 10);
    cdHeader.writeUInt16LE(0, 12);
    cdHeader.writeUInt16LE(0, 14);
    cdHeader.writeUInt32LE(0, 16);
    cdHeader.writeUInt32LE(dataBuf.length, 20);
    cdHeader.writeUInt32LE(dataBuf.length, 24);
    cdHeader.writeUInt16LE(nameBuf.length, 28);
    cdHeader.writeUInt16LE(0, 30);
    cdHeader.writeUInt16LE(0, 32);
    cdHeader.writeUInt16LE(0, 34);
    cdHeader.writeUInt16LE(0, 36);
    cdHeader.writeUInt32LE(0, 38);
    cdHeader.writeUInt32LE(offset, 42);

    centralParts.push(Buffer.concat([cdHeader, nameBuf]));
    offset += localEntry.length;
  }

  const centralDir = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(files.length, 8);
  eocd.writeUInt16LE(files.length, 10);
  eocd.writeUInt32LE(centralDir.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, centralDir, eocd]);
}

async function startServer(
  handler: (req: http.IncomingMessage, body: Buffer, res: http.ServerResponse) => void | Promise<void>
): Promise<{ url: string; close: () => Promise<void> }> {
  const server = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c) => chunks.push(Buffer.from(c)));
    req.on("end", () => {
      void handler(req, Buffer.concat(chunks), res);
    });
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const addr = server.address();
  assert.ok(addr && typeof addr === "object");

  return {
    url: `http://127.0.0.1:${addr.port}`,
    close: () => new Promise<void>((resolve, reject) => server.close((e) => (e ? reject(e) : resolve())))
  };
}

async function run(): Promise<void> {
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "noalg-cws-"));
  const validZipPath = path.join(tempDir, "valid.zip");
  const nestedZipPath = path.join(tempDir, "nested.zip");

  try {
    await fs.writeFile(validZipPath, makeZip([{ name: "manifest.json", content: '{"manifest_version":3}' }]));
    await fs.writeFile(nestedZipPath, makeZip([{ name: "chrome/manifest.json", content: "{}" }]));

    assert.deepEqual(listZipEntries(await fs.readFile(validZipPath)), ["manifest.json"]);
    await readAndValidateZip(validZipPath);
    await assert.rejects(() => readAndValidateZip(nestedZipPath), /manifest\.json at its root/);

    // 1. Happy path with async upload polling (IN_PROGRESS -> SUCCEEDED) + publish
    {
      const calls: string[] = [];
      let statusCalls = 0;
      const srv = await startServer((req, body, res) => {
        calls.push(`${req.method} ${req.url}`);
        res.setHeader("Content-Type", "application/json");

        if (req.url === "/token") {
          assert.ok(body.toString("utf8").includes("grant_type=refresh_token"));
          res.end(JSON.stringify({ access_token: "tok-123" }));
          return;
        }
        if (req.url === "/v2/publishers/pub-1/items/ext-1:fetchStatus") {
          assert.equal(req.headers.authorization, "Bearer tok-123");
          statusCalls++;
          if (statusCalls === 1) {
            res.end(JSON.stringify({ submittedItemRevisionStatus: { state: "PUBLISHED" } }));
          } else if (statusCalls === 2) {
            res.end(JSON.stringify({ lastAsyncUploadState: "IN_PROGRESS" }));
          } else {
            res.end(JSON.stringify({ lastAsyncUploadState: "SUCCEEDED" }));
          }
          return;
        }
        if (req.url === "/upload/v2/publishers/pub-1/items/ext-1:upload") {
          assert.equal(req.headers["content-type"], "application/zip");
          assert.ok(body.length > 30);
          res.end(JSON.stringify({ uploadState: "IN_PROGRESS" }));
          return;
        }
        if (req.url === "/v2/publishers/pub-1/items/ext-1:publish") {
          assert.deepEqual(JSON.parse(body.toString("utf8")), { publishType: "DEFAULT_PUBLISH" });
          res.end(JSON.stringify({ state: "PENDING_REVIEW" }));
          return;
        }
        res.statusCode = 404;
        res.end(JSON.stringify({ error: "unexpected route" }));
      });

      try {
        const result = await publishToChromeWebStore({
          zipPath: validZipPath,
          publisherId: "pub-1",
          extensionId: "ext-1",
          clientId: "cid",
          clientSecret: "csec",
          refreshToken: "rtok",
          baseUrls: { oauth: srv.url, api: srv.url, upload: srv.url },
          pollIntervalMs: 10,
          uploadTimeoutMs: 2000,
          log: () => {}
        });
        assert.equal(result.publishResult?.state, "PENDING_REVIEW");
        assert.equal(statusCalls, 3);
        assert.deepEqual(calls, [
          "POST /token",
          "GET /v2/publishers/pub-1/items/ext-1:fetchStatus",
          "POST /upload/v2/publishers/pub-1/items/ext-1:upload",
          "GET /v2/publishers/pub-1/items/ext-1:fetchStatus",
          "GET /v2/publishers/pub-1/items/ext-1:fetchStatus",
          "POST /v2/publishers/pub-1/items/ext-1:publish"
        ]);
      } finally {
        await srv.close();
      }
    }

    // 2. Pending review blocks upload by default; succeeds when cancelPending=true
    {
      let canceled = false;
      const srv = await startServer((req, _body, res) => {
        res.setHeader("Content-Type", "application/json");
        if (req.url === "/token") {
          res.end(JSON.stringify({ access_token: "tok" }));
          return;
        }
        if (req.url?.endsWith(":fetchStatus")) {
          res.end(JSON.stringify({ submittedItemRevisionStatus: { state: "PENDING_REVIEW" } }));
          return;
        }
        if (req.url?.endsWith(":cancelSubmission")) {
          canceled = true;
          res.end(JSON.stringify({}));
          return;
        }
        if (req.url?.endsWith(":upload")) {
          res.end(JSON.stringify({ uploadState: "SUCCEEDED" }));
          return;
        }
        if (req.url?.endsWith(":publish")) {
          res.end(JSON.stringify({ state: "PENDING_REVIEW" }));
          return;
        }
        res.statusCode = 404;
        res.end("{}");
      });

      try {
        await assert.rejects(
          () =>
            publishToChromeWebStore({
              zipPath: validZipPath,
              publisherId: "p",
              extensionId: "e",
              clientId: "c",
              clientSecret: "s",
              refreshToken: "r",
              cancelPending: false,
              baseUrls: { oauth: srv.url, api: srv.url, upload: srv.url },
              log: () => {}
            }),
          /PENDING_REVIEW/
        );
        assert.equal(canceled, false);

        await publishToChromeWebStore({
          zipPath: validZipPath,
          publisherId: "p",
          extensionId: "e",
          clientId: "c",
          clientSecret: "s",
          refreshToken: "r",
          cancelPending: true,
          baseUrls: { oauth: srv.url, api: srv.url, upload: srv.url },
          log: () => {}
        });
        assert.equal(canceled, true);
      } finally {
        await srv.close();
      }
    }

    // 3. invalid_grant gives clear Testing-mode expiration message
    {
      const srv = await startServer((_req, _body, res) => {
        res.statusCode = 400;
        res.setHeader("Content-Type", "application/json");
        res.end(JSON.stringify({ error: "invalid_grant", error_description: "Token expired" }));
      });

      try {
        await assert.rejects(
          () =>
            publishToChromeWebStore({
              zipPath: validZipPath,
              publisherId: "p",
              extensionId: "e",
              clientId: "c",
              clientSecret: "s",
              refreshToken: "expired",
              baseUrls: { oauth: srv.url, api: srv.url, upload: srv.url },
              log: () => {}
            }),
          /invalid_grant[\s\S]*7 days/
        );
      } finally {
        await srv.close();
      }
    }

    // 4. Hung HTTP endpoint times out via AbortSignal.timeout
    {
      const srv = await startServer((_req, _body, _res) => {
        // Intentionally never respond.
      });

      try {
        await assert.rejects(
          () =>
            publishToChromeWebStore({
              zipPath: validZipPath,
              publisherId: "p",
              extensionId: "e",
              clientId: "c",
              clientSecret: "s",
              refreshToken: "r",
              baseUrls: { oauth: srv.url, api: srv.url, upload: srv.url },
              requestTimeoutMs: 120,
              log: () => {}
            }),
          /abort|timeout/i
        );
      } finally {
        await srv.close();
      }
    }
  } finally {
    await fs.rm(tempDir, { recursive: true, force: true });
  }

  console.log("cws.test: all assertions passed");
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});

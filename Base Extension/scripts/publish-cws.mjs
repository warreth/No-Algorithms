import fs from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";

const DEFAULT_BASE_URLS = {
  oauth: "https://oauth2.googleapis.com",
  api: "https://chromewebstore.googleapis.com",
  upload: "https://chromewebstore.googleapis.com"
};

const DEFAULT_REQUEST_TIMEOUT_MS = 60_000;
const DEFAULT_UPLOAD_POLL_INTERVAL_MS = 2_000;
const DEFAULT_UPLOAD_TIMEOUT_MS = 180_000;

/**
 * Parse ZIP entry filenames from the End of Central Directory record so we
 * verify the archive is a real ZIP containing manifest.json at its root.
 */
export function listZipEntries(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 22) {
    throw new Error("Extension archive is empty or not a valid ZIP file.");
  }

  let eocdOffset = -1;
  const searchStart = Math.max(0, buffer.length - 65_557);
  for (let i = buffer.length - 22; i >= searchStart; i--) {
    if (buffer.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset === -1) {
    throw new Error("Extension archive is missing the ZIP central directory.");
  }

  const totalEntries = buffer.readUInt16LE(eocdOffset + 10);
  const cdOffset = buffer.readUInt32LE(eocdOffset + 16);
  const names = [];
  let cursor = cdOffset;

  for (let i = 0; i < totalEntries; i++) {
    if (cursor + 46 > buffer.length || buffer.readUInt32LE(cursor) !== 0x02014b50) {
      throw new Error("Extension archive has a corrupted ZIP central directory.");
    }
    const nameLen = buffer.readUInt16LE(cursor + 28);
    const extraLen = buffer.readUInt16LE(cursor + 30);
    const commentLen = buffer.readUInt16LE(cursor + 32);
    const nameStart = cursor + 46;
    const nameEnd = nameStart + nameLen;
    if (nameEnd > buffer.length) {
      throw new Error("Extension archive entry name exceeds buffer length.");
    }
    names.push(buffer.subarray(nameStart, nameEnd).toString("utf8"));
    cursor = nameEnd + extraLen + commentLen;
  }

  return names;
}

export async function readAndValidateZip(zipPath) {
  const resolved = path.resolve(zipPath);
  const buffer = await fs.readFile(resolved);
  const entries = listZipEntries(buffer);
  const normalized = entries.map((e) => e.replace(/\\/g, "/"));
  if (!normalized.includes("manifest.json")) {
    throw new Error(
      `ZIP archive ${resolved} must contain manifest.json at its root. Found: ${normalized.slice(0, 8).join(", ")}`
    );
  }
  return buffer;
}

async function fetchJson(url, options, timeoutMs) {
  const res = await fetch(url, {
    ...options,
    signal: AbortSignal.timeout(timeoutMs)
  });

  const rawText = await res.text();
  let json = null;
  if (rawText) {
    try {
      json = JSON.parse(rawText);
    } catch {
      json = null;
    }
  }

  return { ok: res.ok, status: res.status, json, rawText };
}

function formatErrorBody(res) {
  if (res.json?.error?.message) return res.json.error.message;
  if (res.json?.error_description) return res.json.error_description;
  if (res.json?.error) {
    return typeof res.json.error === "string"
      ? res.json.error
      : JSON.stringify(res.json.error);
  }
  return res.rawText || `HTTP ${res.status}`;
}

export async function exchangeRefreshToken({
  clientId,
  clientSecret,
  refreshToken,
  oauthBaseUrl = DEFAULT_BASE_URLS.oauth,
  timeoutMs = DEFAULT_REQUEST_TIMEOUT_MS
}) {
  const body = new URLSearchParams({
    client_id: clientId,
    client_secret: clientSecret,
    refresh_token: refreshToken,
    grant_type: "refresh_token"
  });

  const res = await fetchJson(
    `${oauthBaseUrl}/token`,
    {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body
    },
    timeoutMs
  );

  if (!res.ok || !res.json?.access_token) {
    const errCode = res.json?.error || "";
    const detail = formatErrorBody(res);
    if (errCode === "invalid_grant") {
      throw new Error(
        `OAuth token refresh failed with invalid_grant (${detail}). If the Google Cloud OAuth consent screen is in Testing mode, refresh tokens expire after 7 days. Publish the consent screen to Production and regenerate CHROME_REFRESH_TOKEN.`
      );
    }
    throw new Error(`OAuth token refresh failed (HTTP ${res.status}): ${detail}`);
  }

  return res.json.access_token;
}

function itemBasePath(apiBaseUrl, publisherId, extensionId) {
  const pub = encodeURIComponent(publisherId);
  const ext = encodeURIComponent(extensionId);
  return `${apiBaseUrl}/v2/publishers/${pub}/items/${ext}`;
}

export async function fetchItemStatus({
  accessToken,
  publisherId,
  extensionId,
  apiBaseUrl = DEFAULT_BASE_URLS.api,
  timeoutMs = DEFAULT_REQUEST_TIMEOUT_MS
}) {
  const url = `${itemBasePath(apiBaseUrl, publisherId, extensionId)}:fetchStatus`;
  const res = await fetchJson(
    url,
    {
      method: "GET",
      headers: { Authorization: `Bearer ${accessToken}` }
    },
    timeoutMs
  );

  if (!res.ok) {
    throw new Error(`fetchStatus failed (HTTP ${res.status}): ${formatErrorBody(res)}`);
  }

  return res.json || {};
}

export async function cancelPendingSubmission({
  accessToken,
  publisherId,
  extensionId,
  apiBaseUrl = DEFAULT_BASE_URLS.api,
  timeoutMs = DEFAULT_REQUEST_TIMEOUT_MS
}) {
  const url = `${itemBasePath(apiBaseUrl, publisherId, extensionId)}:cancelSubmission`;
  const res = await fetchJson(
    url,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json"
      },
      body: "{}"
    },
    timeoutMs
  );

  if (!res.ok) {
    throw new Error(`cancelSubmission failed (HTTP ${res.status}): ${formatErrorBody(res)}`);
  }

  return res.json || {};
}

export async function uploadExtensionZip({
  accessToken,
  publisherId,
  extensionId,
  zipBuffer,
  uploadBaseUrl = DEFAULT_BASE_URLS.upload,
  timeoutMs = DEFAULT_REQUEST_TIMEOUT_MS
}) {
  const pub = encodeURIComponent(publisherId);
  const ext = encodeURIComponent(extensionId);
  const url = `${uploadBaseUrl}/upload/v2/publishers/${pub}/items/${ext}:upload`;

  const res = await fetchJson(
    url,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/zip"
      },
      body: zipBuffer
    },
    timeoutMs
  );

  if (!res.ok) {
    throw new Error(`Upload failed (HTTP ${res.status}): ${formatErrorBody(res)}`);
  }

  return res.json || {};
}

export async function waitForUpload({
  accessToken,
  publisherId,
  extensionId,
  apiBaseUrl = DEFAULT_BASE_URLS.api,
  requestTimeoutMs = DEFAULT_REQUEST_TIMEOUT_MS,
  pollIntervalMs = DEFAULT_UPLOAD_POLL_INTERVAL_MS,
  uploadTimeoutMs = DEFAULT_UPLOAD_TIMEOUT_MS
}) {
  const deadline = Date.now() + uploadTimeoutMs;

  while (Date.now() < deadline) {
    const status = await fetchItemStatus({
      accessToken,
      publisherId,
      extensionId,
      apiBaseUrl,
      timeoutMs: requestTimeoutMs
    });

    const state = status.lastAsyncUploadState;
    if (state === "SUCCEEDED") {
      return status;
    }
    if (state === "FAILED") {
      throw new Error(`Async extension upload failed: ${JSON.stringify(status)}`);
    }

    const remaining = deadline - Date.now();
    if (remaining <= 0) break;
    await new Promise((resolve) => setTimeout(resolve, Math.min(pollIntervalMs, remaining)));
  }

  throw new Error(`Timed out waiting for async upload to finish after ${uploadTimeoutMs}ms.`);
}

export async function publishItem({
  accessToken,
  publisherId,
  extensionId,
  apiBaseUrl = DEFAULT_BASE_URLS.api,
  timeoutMs = DEFAULT_REQUEST_TIMEOUT_MS,
  publishType = "DEFAULT_PUBLISH"
}) {
  const url = `${itemBasePath(apiBaseUrl, publisherId, extensionId)}:publish`;
  const res = await fetchJson(
    url,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ publishType })
    },
    timeoutMs
  );

  if (!res.ok) {
    throw new Error(`Publish failed (HTTP ${res.status}): ${formatErrorBody(res)}`);
  }

  return res.json || {};
}

function isReviewPending(status) {
  const revState = status?.submittedItemRevisionStatus?.state || "";
  return revState === "PENDING_REVIEW" || revState === "STAGED";
}

export async function publishToChromeWebStore({
  zipPath,
  publisherId,
  extensionId,
  clientId,
  clientSecret,
  refreshToken,
  cancelPending = false,
  publish = true,
  baseUrls = DEFAULT_BASE_URLS,
  requestTimeoutMs = DEFAULT_REQUEST_TIMEOUT_MS,
  pollIntervalMs = DEFAULT_UPLOAD_POLL_INTERVAL_MS,
  uploadTimeoutMs = DEFAULT_UPLOAD_TIMEOUT_MS,
  log = console.log
}) {
  const zipBuffer = await readAndValidateZip(zipPath);
  log(`Validated ZIP (${zipBuffer.length} bytes).`);

  log("Exchanging OAuth refresh token...");
  const accessToken = await exchangeRefreshToken({
    clientId,
    clientSecret,
    refreshToken,
    oauthBaseUrl: baseUrls.oauth,
    timeoutMs: requestTimeoutMs
  });

  log("Checking current Chrome Web Store item status...");
  const currentStatus = await fetchItemStatus({
    accessToken,
    publisherId,
    extensionId,
    apiBaseUrl: baseUrls.api,
    timeoutMs: requestTimeoutMs
  });

  if (isReviewPending(currentStatus)) {
    const state = currentStatus.submittedItemRevisionStatus.state;
    if (cancelPending) {
      log(`Existing submission is ${state}. Canceling pending submission...`);
      await cancelPendingSubmission({
        accessToken,
        publisherId,
        extensionId,
        apiBaseUrl: baseUrls.api,
        timeoutMs: requestTimeoutMs
      });
    } else {
      throw new Error(
        `Item currently has a submission in state ${state}. Wait for review to complete or re-run with CWS_CANCEL_PENDING=true.`
      );
    }
  }

  log("Uploading extension package via API v2...");
  const uploadResult = await uploadExtensionZip({
    accessToken,
    publisherId,
    extensionId,
    zipBuffer,
    uploadBaseUrl: baseUrls.upload,
    timeoutMs: requestTimeoutMs
  });

  if (uploadResult.uploadState === "IN_PROGRESS") {
    log("Upload is processing asynchronously. Polling status...");
    await waitForUpload({
      accessToken,
      publisherId,
      extensionId,
      apiBaseUrl: baseUrls.api,
      requestTimeoutMs,
      pollIntervalMs,
      uploadTimeoutMs
    });
  } else if (uploadResult.uploadState === "FAILED") {
    throw new Error(`Upload failed immediately: ${JSON.stringify(uploadResult)}`);
  }

  let publishResult = null;
  if (publish) {
    log("Submitting uploaded package for publishing...");
    publishResult = await publishItem({
      accessToken,
      publisherId,
      extensionId,
      apiBaseUrl: baseUrls.api,
      timeoutMs: requestTimeoutMs
    });
    log(`Publish response state: ${publishResult.state || "OK"}`);
  } else {
    log("Upload completed (publish skipped).");
  }

  return { uploadResult, publishResult };
}

function requiredEnv(name) {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}

async function runCli() {
  const zipPath = requiredEnv("CHROME_ZIP_PATH");
  const publisherId = requiredEnv("CHROME_PUBLISHER_ID");
  const extensionId = requiredEnv("CHROME_EXTENSION_ID");
  const clientId = requiredEnv("CHROME_CLIENT_ID");
  const clientSecret = requiredEnv("CHROME_CLIENT_SECRET");
  const refreshToken = requiredEnv("CHROME_REFRESH_TOKEN");
  const cancelPending = process.env.CWS_CANCEL_PENDING === "true";
  const publish = process.env.CWS_PUBLISH !== "false";

  await publishToChromeWebStore({
    zipPath,
    publisherId,
    extensionId,
    clientId,
    clientSecret,
    refreshToken,
    cancelPending,
    publish
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  runCli().catch((err) => {
    console.error(err instanceof Error ? err.message : String(err));
    process.exit(1);
  });
}

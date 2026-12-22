#!/usr/bin/env node
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const API_BASE = 'https://api.addons.microsoftedge.microsoft.com';
const POLL_INTERVAL_MS = 10_000;
const POLL_TIMEOUT_MS = 10 * 60 * 1000;
const MAX_NOTES_LENGTH = 1950;

function requireEnv(name) {
  const value = process.env[name]?.trim();
  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}

function extractOperationId(locationHeader) {
  if (!locationHeader) {
    throw new Error('Response is missing the Location header containing operationID.');
  }
  const trimmed = locationHeader.trim().replace(/\/+$/, '');
  const segments = trimmed.split('/');
  const opId = segments[segments.length - 1];
  if (!opId) {
    throw new Error(`Unable to parse operationID from Location header: ${locationHeader}`);
  }
  return opId;
}

async function parseResponseBody(response) {
  const text = await response.text();
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

function formatError(prefix, status, body) {
  const detail = typeof body === 'string' ? body : JSON.stringify(body, null, 2);
  return new Error(`${prefix} (HTTP ${status}):\n${detail || '(empty response)'}`);
}

async function pollOperation(url, headers, label) {
  const deadline = Date.now() + POLL_TIMEOUT_MS;

  while (Date.now() < deadline) {
    const res = await fetch(url, { method: 'GET', headers });
    const body = await parseResponseBody(res);

    if (!res.ok) {
      throw formatError(`Failed to poll ${label} status`, res.status, body);
    }

    const status = body?.status;
    console.log(`[Edge API] ${label} status: ${status ?? 'Unknown'}`);

    if (status === 'Succeeded') {
      return body;
    }

    if (status === 'Failed') {
      throw new Error(
        `[Edge API] ${label} failed:\n${JSON.stringify(body, null, 2)}`
      );
    }

    await new Promise((r) => setTimeout(r, POLL_INTERVAL_MS));
  }

  throw new Error(`[Edge API] Timed out waiting for ${label} to finish.`);
}

function buildNotes(rawNotes, version) {
  const defaultTestGuide = [
    `KeyPiP v${version} update.`,
    'No account or login credentials are required to test KeyPiP.',
    'How to test:',
    '1. Open any webpage with an HTML5 video and start playback.',
    '2. Click the KeyPiP toolbar icon to open or close the Picture-in-Picture floating window.',
    '3. Configure shortcuts in edge://extensions/shortcuts (play/pause, forward, backward, volumeUp, volumeDown, exit, reopen) and test controlling the PiP video from another tab.',
    '4. Open Extension options to adjust seek/volume intervals, playlist PiP persistence, or use the Edge Restricted Shortcut Helper.'
  ].join('\n');

  const extra = rawNotes?.trim();
  const combined = extra
    ? `Release notes (v${version}):\n${extra}\n\n---\n${defaultTestGuide}`
    : defaultTestGuide;

  if (combined.length <= MAX_NOTES_LENGTH) {
    return combined;
  }
  return `${combined.slice(0, MAX_NOTES_LENGTH - 3)}...`;
}

async function main() {
  const productId = requireEnv('EDGE_PRODUCT_ID');
  const clientId = requireEnv('EDGE_CLIENT_ID');
  const apiKey = requireEnv('EDGE_API_KEY');
  const zipPath = resolve(process.env.PACKAGE_PATH || 'package.zip');
  const version = process.env.EXTENSION_VERSION?.trim() || 'unknown';
  const notes = buildNotes(process.env.PUBLISH_NOTES, version);

  const authHeaders = {
    Authorization: `ApiKey ${apiKey}`,
    'X-ClientID': clientId
  };

  console.log(`[Edge API] Reading package from ${zipPath}`);
  const zipBuffer = await readFile(zipPath);
  console.log(`[Edge API] Package size: ${zipBuffer.byteLength} bytes`);

  // Step 1: Upload package to draft submission
  const uploadUrl = `${API_BASE}/v1/products/${encodeURIComponent(productId)}/submissions/draft/package`;
  console.log('[Edge API] Uploading package...');
  const uploadRes = await fetch(uploadUrl, {
    method: 'POST',
    headers: {
      ...authHeaders,
      'Content-Type': 'application/zip'
    },
    body: zipBuffer
  });

  if (uploadRes.status !== 202) {
    const body = await parseResponseBody(uploadRes);
    throw formatError('Package upload request rejected', uploadRes.status, body);
  }

  const uploadOpId = extractOperationId(uploadRes.headers.get('location'));
  console.log(`[Edge API] Package upload accepted. Operation ID: ${uploadOpId}`);

  // Step 2: Poll package upload & validation status
  const uploadStatusUrl = `${API_BASE}/v1/products/${encodeURIComponent(productId)}/submissions/draft/package/operations/${encodeURIComponent(uploadOpId)}`;
  await pollOperation(uploadStatusUrl, authHeaders, 'package upload');
  console.log('[Edge API] Package uploaded and validated successfully.');

  // Step 3: Publish draft submission for certification review
  const publishUrl = `${API_BASE}/v1/products/${encodeURIComponent(productId)}/submissions`;
  console.log('[Edge API] Submitting extension for certification review...');
  const publishRes = await fetch(publishUrl, {
    method: 'POST',
    headers: {
      ...authHeaders,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({ notes })
  });

  if (publishRes.status !== 202) {
    const body = await parseResponseBody(publishRes);
    throw formatError('Publish submission request rejected', publishRes.status, body);
  }

  const publishOpId = extractOperationId(publishRes.headers.get('location'));
  console.log(`[Edge API] Publish request accepted. Operation ID: ${publishOpId}`);

  // Step 4: Poll publish status
  const publishStatusUrl = `${API_BASE}/v1/products/${encodeURIComponent(productId)}/submissions/operations/${encodeURIComponent(publishOpId)}`;
  await pollOperation(publishStatusUrl, authHeaders, 'publish submission');
  console.log('[Edge API] Extension successfully submitted for Microsoft Edge Add-ons review!');
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});

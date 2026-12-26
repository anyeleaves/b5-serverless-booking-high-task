import { spawn } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));

export const workspaceDir = path.resolve(
  process.env.WORKSPACE_DIR || path.join(here, '..', 'workspace'),
);

export async function normalizedSha256(relativePath) {
  const buffer = await readFile(path.join(workspaceDir, relativePath));
  const normalized = Buffer.from(buffer.toString('utf8').replace(/\r\n/g, '\n'), 'utf8');
  return crypto.createHash('sha256').update(normalized).digest('hex');
}

export async function assertFrozenFixtures() {
  const expected = JSON.parse(await readFile(path.join(here, 'frozen-hashes.json'), 'utf8'));
  for (const [relativePath, expectedHash] of Object.entries(expected.files)) {
    let actualHash;
    try {
      actualHash = await normalizedSha256(relativePath);
    } catch (err) {
      throw new Error(`Fixture file missing: ${relativePath} (${err.message})`);
    }
    if (actualHash !== expectedHash) {
      throw new Error(
        `Fixture file was modified: ${relativePath}. lib/store.mjs and data/seed.mjs are fixed exercise fixtures and must not be changed.`,
      );
    }
  }
}

export async function startDevServer({ cwd = workspaceDir, timeoutMs = 20000 } = {}) {
  const child = spawn(process.execPath, ['scripts/dev-server.mjs'], {
    cwd,
    env: { ...process.env, PORT: '0' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  let stdout = '';
  let stderr = '';
  let exited = false;
  let exitInfo = null;

  child.stderr.on('data', (chunk) => {
    stderr += chunk.toString();
  });
  child.on('exit', (code, signal) => {
    exited = true;
    exitInfo = { code, signal };
  });

  const port = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error(`Timed out waiting for dev server. stderr: ${stderr.slice(-2000)}`));
    }, timeoutMs);
    child.stdout.on('data', (chunk) => {
      stdout += chunk.toString();
      const match = /DEV_SERVER_READY\s+(\d+)/.exec(stdout);
      if (match) {
        clearTimeout(timer);
        resolve(Number(match[1]));
      }
    });
    child.on('exit', () => {
      clearTimeout(timer);
      reject(
        new Error(
          `Dev server exited before it was ready (code=${exitInfo?.code}, signal=${exitInfo?.signal}). stderr: ${stderr.slice(-2000)}`,
        ),
      );
    });
  }).catch((err) => {
    throw err;
  });

  return {
    child,
    port,
    baseUrl: `http://127.0.0.1:${port}`,
    get stderr() {
      return stderr;
    },
    async stop() {
      if (exited) return;
      child.kill();
      await new Promise((resolve) => {
        const timer = setTimeout(resolve, 3000);
        child.once('exit', () => {
          clearTimeout(timer);
          resolve();
        });
      });
    },
  };
}

export async function fetchJson(url, options = {}) {
  const response = await fetch(url, options);
  let body = null;
  try {
    body = await response.json();
  } catch {
    body = null;
  }
  return { status: response.status, body, headers: response.headers };
}

export function localDateForInstant(isoString, timeZone) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date(isoString));
  const map = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${map.year}-${map.month}-${map.day}`;
}

export async function getSeedData() {
  const mod = await import(pathToFileURL(path.join(workspaceDir, 'data/seed.mjs')).href);
  return mod.createSeed();
}

export async function importWorkspaceModule(relativePath) {
  return import(pathToFileURL(path.join(workspaceDir, relativePath)).href);
}

export function authHeaders(userNumber, extra = {}) {
  return {
    authorization: `Bearer demo-token-user${userNumber}`,
    ...extra,
  };
}

export async function findAvailableSlot(baseUrl, { serviceId, date, timeZone }) {
  const url = new URL('/api/slots', baseUrl);
  url.searchParams.set('serviceId', serviceId);
  url.searchParams.set('date', date);
  url.searchParams.set('tz', timeZone);
  url.searchParams.set('limit', '50');
  const result = await fetchJson(url);
  if (result.status !== 200) {
    throw new Error(`Could not list slots for ${serviceId}/${date}/${timeZone}: ${result.status}`);
  }
  const slot = (result.body?.items || []).find((item) => item.available);
  if (!slot) {
    throw new Error(`No available slot for ${serviceId}/${date}/${timeZone}`);
  }
  return slot;
}

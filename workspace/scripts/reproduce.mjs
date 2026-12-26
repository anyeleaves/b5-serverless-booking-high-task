// Reproduce the three reported integration defects against the local server.
// Run from the workspace: node scripts/reproduce.mjs
// On the fixed workspace this should print "all reproduction checks passed".
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const cwd = path.resolve(here, '..');
const child = spawn(process.execPath, ['scripts/dev-server.mjs'], {
  cwd,
  env: { ...process.env, PORT: '0' },
  stdio: ['ignore', 'pipe', 'pipe'],
});

let stderr = '';
child.stderr.on('data', (chunk) => {
  stderr += chunk.toString();
});

function waitForPort() {
  return new Promise((resolve, reject) => {
    let output = '';
    const timer = setTimeout(() => reject(new Error(`server timeout: ${stderr}`)), 15000);
    child.stdout.on('data', (chunk) => {
      output += chunk.toString();
      const match = /DEV_SERVER_READY\s+(\d+)/.exec(output);
      if (match) {
        clearTimeout(timer);
        resolve(Number(match[1]));
      }
    });
    child.on('exit', (code) => {
      clearTimeout(timer);
      reject(new Error(`server exited ${code}: ${stderr}`));
    });
  });
}

function localDate(iso, timeZone) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date(iso));
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
}

async function getJson(url, options) {
  const response = await fetch(url, options);
  let body = null;
  try {
    body = await response.json();
  } catch {
    body = null;
  }
  return { status: response.status, body };
}

try {
  const port = await waitForPort();
  const base = `http://127.0.0.1:${port}`;
  const failures = [];

  const date = '2027-01-05';
  const timeZone = 'Asia/Shanghai';
  const slotsUrl = new URL('/api/slots', base);
  slotsUrl.searchParams.set('serviceId', 'svc_001');
  slotsUrl.searchParams.set('date', date);
  slotsUrl.searchParams.set('tz', timeZone);
  slotsUrl.searchParams.set('limit', '50');
  const slots = await getJson(slotsUrl);
  const early = slots.body?.items?.some((item) => item.id === 'slot_svc_001_20270104T163000Z');
  const allLocal = slots.body?.items?.every((item) => localDate(item.startUtc, timeZone) === date);
  if (slots.status !== 200 || !early || !allLocal) {
    failures.push(
      `timezone filter: status=${slots.status}, earlySlot=${Boolean(early)}, allLocalDate=${Boolean(allLocal)}`,
    );
  }

  const firstUrl = new URL('/api/slots', base);
  firstUrl.searchParams.set('serviceId', 'svc_001');
  firstUrl.searchParams.set('date', date);
  firstUrl.searchParams.set('tz', timeZone);
  firstUrl.searchParams.set('limit', '5');
  const first = await getJson(firstUrl);
  let paginationOk = false;
  if (first.status === 200 && first.body?.nextCursor) {
    const secondUrl = new URL(firstUrl);
    secondUrl.searchParams.set('cursor', first.body.nextCursor);
    const second = await getJson(secondUrl);
    const firstIds = new Set(first.body.items.map((item) => item.id));
    paginationOk =
      second.status === 200 &&
      Array.isArray(second.body?.items) &&
      second.body.items.length > 0 &&
      second.body.items.every((item) => !firstIds.has(item.id));
  }
  if (!paginationOk) failures.push('cursor pagination: second page missing or repeats the first page');

  const listUrl = new URL('/api/slots', base);
  listUrl.searchParams.set('serviceId', 'svc_002');
  listUrl.searchParams.set('date', '2027-01-08');
  listUrl.searchParams.set('tz', timeZone);
  listUrl.searchParams.set('limit', '50');
  const list = await getJson(listUrl);
  const available = list.body?.items?.find((item) => item.available);
  let idempotencyOk = false;
  if (available) {
    const headers = {
      authorization: 'Bearer demo-token-user1',
      'content-type': 'application/json',
      'idempotency-key': 'reproduce-key-1',
    };
    const body = JSON.stringify({ slotId: available.id });
    const a = await getJson(`${base}/api/appointments`, { method: 'POST', headers, body });
    const b = await getJson(`${base}/api/appointments`, { method: 'POST', headers, body });
    idempotencyOk =
      (a.status === 200 || a.status === 201) &&
      (b.status === 200 || b.status === 201) &&
      a.body?.appointment?.id &&
      a.body.appointment.id === b.body?.appointment?.id;
  }
  if (!idempotencyOk) failures.push('Idempotency-Key retry: missing, rejected, or returned a different appointment');

  if (failures.length === 0) {
    console.log('all reproduction checks passed');
  } else {
    console.log('reproduced defects:');
    for (const failure of failures) console.log(`- ${failure}`);
    process.exitCode = 1;
  }
} catch (err) {
  console.error(`reproduction harness failed: ${err.message}`);
  process.exitCode = 1;
} finally {
  child.kill();
}

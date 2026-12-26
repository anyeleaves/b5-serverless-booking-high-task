import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { assertFrozenFixtures, importWorkspaceModule, workspaceDir } from './helpers.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));

let createApiClient;
let ApiError;

test.before(async () => {
  await assertFrozenFixtures();
  ({ createApiClient, ApiError } = await importWorkspaceModule('public/api-client.mjs'));
});

test('client forwards the calendar date unchanged and forwards cursor/tz/limit', async () => {
  const child = spawnSync(process.execPath, [path.join(here, 'client-date-child.mjs')], {
    env: { ...process.env, TZ: 'Asia/Shanghai', WORKSPACE_DIR: workspaceDir },
    encoding: 'utf8',
  });
  assert.equal(child.status, 0, child.stderr);
  const { url } = JSON.parse(child.stdout.trim());
  const parsed = new URL(url);
  assert.equal(parsed.searchParams.get('date'), '2027-01-05');
  assert.equal(parsed.searchParams.get('tz'), 'Asia/Shanghai');
  assert.equal(parsed.searchParams.get('cursor'), 'CUR123');
  assert.equal(parsed.searchParams.get('limit'), '5');
});

test('client sends the Idempotency-Key and auth headers on booking', async () => {
  let captured = null;
  const fetchImpl = async (url, options) => {
    captured = { url: String(url), options };
    return {
      ok: true,
      status: 200,
      json: async () => ({ appointment: { id: 'apt_test' } }),
    };
  };
  const client = createApiClient({ baseUrl: 'http://example.test', fetchImpl });
  await client.createAppointment({
    slotId: 'slot_svc_001_20270105T000000Z',
    token: 'demo-token-user1',
    idempotencyKey: 'client-test-key',
  });
  assert.ok(captured);
  assert.equal(captured.url, 'http://example.test/api/appointments');
  assert.equal(captured.options.method, 'POST');
  assert.equal(captured.options.headers.authorization, 'Bearer demo-token-user1');
  assert.equal(captured.options.headers['idempotency-key'], 'client-test-key');
  assert.deepEqual(JSON.parse(captured.options.body), {
    slotId: 'slot_svc_001_20270105T000000Z',
  });
});

test('client surfaces API errors with status and code', async () => {
  const fetchImpl = async () => ({
    ok: false,
    status: 409,
    statusText: 'Conflict',
    json: async () => ({ error: { code: 'SLOT_UNAVAILABLE', message: 'slot taken' } }),
  });
  const client = createApiClient({ baseUrl: 'http://example.test', fetchImpl });
  await assert.rejects(
    () => client.createAppointment({ slotId: 'x', token: 't', idempotencyKey: 'k' }),
    (err) => err instanceof ApiError && err.status === 409 && err.code === 'SLOT_UNAVAILABLE',
  );
});

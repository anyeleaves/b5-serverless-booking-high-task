import test from 'node:test';
import assert from 'node:assert/strict';

import {
  assertFrozenFixtures,
  startDevServer,
  fetchJson,
  localDateForInstant,
  getSeedData,
  authHeaders,
  findAvailableSlot,
} from './helpers.mjs';

let server;
let seed;

function slotUrl(baseUrl, params) {
  const url = new URL('/api/slots', baseUrl);
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined) url.searchParams.set(key, String(value));
  }
  return url;
}

test.before(async () => {
  await assertFrozenFixtures();
  seed = await getSeedData();
  server = await startDevServer();
});

test.after(async () => {
  await server?.stop();
});

test('health endpoint and static page are reachable', async () => {
  const health = await fetchJson(`${server.baseUrl}/api/health`);
  assert.equal(health.status, 200);
  assert.equal(health.body.ok, true);

  const pageResponse = await fetch(`${server.baseUrl}/`);
  assert.equal(pageResponse.status, 200);
  assert.match(await pageResponse.text(), /在线预约/);
});

test('services search and sorting are preserved', async () => {
  const url = new URL('/api/services', server.baseUrl);
  url.searchParams.set('q', '咨询');
  url.searchParams.set('sort', 'price_asc');
  const result = await fetchJson(url);
  assert.equal(result.status, 200);
  assert.deepEqual(
    result.body.items.map((service) => service.id),
    ['svc_001', 'svc_002'],
  );

  const bad = await fetchJson(`${server.baseUrl}/api/services?sort=not-a-sort`);
  assert.equal(bad.status, 400);
});

test('every returned slot belongs to the requested local date for many time zones', async () => {
  const timeZones = [
    'Asia/Shanghai',
    'America/New_York',
    'Europe/Berlin',
    'Asia/Kolkata',
    'Pacific/Auckland',
    'America/St_Johns',
    'Pacific/Chatham',
    'UTC',
  ];
  const date = '2027-01-05';
  const serviceId = 'svc_001';

  for (const timeZone of timeZones) {
    const expected = seed.slots
      .filter(
        (slot) =>
          slot.serviceId === serviceId && localDateForInstant(slot.startUtc, timeZone) === date,
      )
      .sort((a, b) => a.startUtc.localeCompare(b.startUtc) || a.id.localeCompare(b.id));

    const result = await fetchJson(
      slotUrl(server.baseUrl, { serviceId, date, tz: timeZone, limit: 50 }),
    );
    assert.equal(result.status, 200, `status for ${timeZone}`);
    assert.ok(result.body.items.length > 0, `slots for ${timeZone}`);
    assert.deepEqual(
      result.body.items.map((item) => item.id),
      expected.map((slot) => slot.id),
      `slot set for ${timeZone}`,
    );
    for (const item of result.body.items) {
      assert.equal(localDateForInstant(item.startUtc, timeZone), date, `local date for ${timeZone}`);
    }
  }
});

test('slot query validation rejects bad dates, time zones, limits, and services', async () => {
  const badTimeZone = await fetchJson(
    slotUrl(server.baseUrl, {
      serviceId: 'svc_001',
      date: '2027-01-05',
      tz: 'Not/AZone',
      limit: 10,
    }),
  );
  assert.equal(badTimeZone.status, 400);

  const badDate = await fetchJson(
    slotUrl(server.baseUrl, {
      serviceId: 'svc_001',
      date: '2027-02-30',
      tz: 'Asia/Shanghai',
      limit: 10,
    }),
  );
  assert.equal(badDate.status, 400);

  for (const limit of [0, 51, 'abc']) {
    const badLimit = await fetchJson(
      slotUrl(server.baseUrl, {
        serviceId: 'svc_001',
        date: '2027-01-05',
        tz: 'Asia/Shanghai',
        limit,
      }),
    );
    assert.equal(badLimit.status, 400, `limit ${limit}`);
  }

  const missingService = await fetchJson(
    slotUrl(server.baseUrl, { date: '2027-01-05', tz: 'Asia/Shanghai' }),
  );
  assert.equal(missingService.status, 400);

  const unknownService = await fetchJson(
    slotUrl(server.baseUrl, {
      serviceId: 'svc_missing',
      date: '2027-01-05',
      tz: 'Asia/Shanghai',
    }),
  );
  assert.equal(unknownService.status, 404);
});

test('cursor pagination covers every slot once and in stable order', async () => {
  const params = {
    serviceId: 'svc_001',
    date: '2027-01-05',
    tz: 'Asia/Shanghai',
  };
  const expected = seed.slots
    .filter(
      (slot) =>
        slot.serviceId === params.serviceId &&
        localDateForInstant(slot.startUtc, params.tz) === params.date,
    )
    .sort((a, b) => a.startUtc.localeCompare(b.startUtc) || a.id.localeCompare(b.id))
    .map((slot) => slot.id);

  const collected = [];
  let cursor = undefined;
  for (let page = 0; page < 30; page += 1) {
    const result = await fetchJson(
      slotUrl(server.baseUrl, { ...params, limit: 7, cursor }),
    );
    assert.equal(result.status, 200);
    assert.ok(result.body.items.length > 0);
    assert.ok(result.body.items.length <= 7);
    for (const item of result.body.items) collected.push(item.id);
    if (!result.body.nextCursor) break;
    cursor = result.body.nextCursor;
    assert.ok(page < 29, 'pagination did not terminate');
  }
  assert.deepEqual(collected, expected);

  const invalid = await fetchJson(
    slotUrl(server.baseUrl, { ...params, limit: 7, cursor: 'this-is-not-a-cursor' }),
  );
  assert.equal(invalid.status, 400);

  const first = await fetchJson(slotUrl(server.baseUrl, { ...params, limit: 5 }));
  assert.ok(first.body.nextCursor);
  const crossQuery = await fetchJson(
    slotUrl(server.baseUrl, {
      serviceId: 'svc_002',
      date: '2027-01-05',
      tz: 'Asia/Shanghai',
      limit: 5,
      cursor: first.body.nextCursor,
    }),
  );
  assert.equal(crossQuery.status, 400);
});

test('idempotency: retries replay, conflicts do not duplicate, and missing key is rejected', async () => {
  const slot = await findAvailableSlot(server.baseUrl, {
    serviceId: 'svc_003',
    date: '2027-01-08',
    timeZone: 'Asia/Shanghai',
  });

  const noKey = await fetchJson(`${server.baseUrl}/api/appointments`, {
    method: 'POST',
    headers: authHeaders(1, { 'content-type': 'application/json' }),
    body: JSON.stringify({ slotId: slot.id }),
  });
  assert.equal(noKey.status, 400);

  const key = 'api-idempotency-key-1';
  const headers = authHeaders(1, {
    'content-type': 'application/json',
    'idempotency-key': key,
  });
  const first = await fetchJson(`${server.baseUrl}/api/appointments`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ slotId: slot.id }),
  });
  assert.ok(first.status === 200 || first.status === 201);
  assert.ok(first.body.appointment.id);

  const replay = await fetchJson(`${server.baseUrl}/api/appointments`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ slotId: slot.id }),
  });
  assert.ok(replay.status === 200 || replay.status === 201);
  assert.equal(replay.body.appointment.id, first.body.appointment.id);

  const differentKey = await fetchJson(`${server.baseUrl}/api/appointments`, {
    method: 'POST',
    headers: authHeaders(1, {
      'content-type': 'application/json',
      'idempotency-key': 'api-idempotency-key-2',
    }),
    body: JSON.stringify({ slotId: slot.id }),
  });
  assert.equal(differentKey.status, 409);

  const otherSlot = await findAvailableSlot(server.baseUrl, {
    serviceId: 'svc_003',
    date: '2027-01-08',
    timeZone: 'Asia/Shanghai',
  });
  const reusedForOtherSlot = await fetchJson(`${server.baseUrl}/api/appointments`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ slotId: otherSlot.id }),
  });
  assert.equal(reusedForOtherSlot.status, 409);

  const mine = await fetchJson(`${server.baseUrl}/api/appointments`, {
    headers: authHeaders(1),
  });
  assert.equal(mine.status, 200);
  assert.equal(
    mine.body.items.filter((appointment) => appointment.slotId === slot.id && appointment.status === 'confirmed')
      .length,
    1,
  );

  const missingAuth = await fetchJson(`${server.baseUrl}/api/appointments`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'idempotency-key': 'api-no-auth-key' },
    body: JSON.stringify({ slotId: otherSlot.id }),
  });
  assert.equal(missingAuth.status, 401);
});

test('concurrent bookings serialize: same key creates one, different keys create exactly one', async () => {
  const sameKeySlot = await findAvailableSlot(server.baseUrl, {
    serviceId: 'svc_002',
    date: '2027-01-09',
    timeZone: 'Asia/Shanghai',
  });
  const sameKey = 'api-concurrent-same-key';
  const sameKeyHeaders = authHeaders(1, {
    'content-type': 'application/json',
    'idempotency-key': sameKey,
  });
  const sameKeyResults = await Promise.all([
    fetchJson(`${server.baseUrl}/api/appointments`, {
      method: 'POST',
      headers: sameKeyHeaders,
      body: JSON.stringify({ slotId: sameKeySlot.id }),
    }),
    fetchJson(`${server.baseUrl}/api/appointments`, {
      method: 'POST',
      headers: sameKeyHeaders,
      body: JSON.stringify({ slotId: sameKeySlot.id }),
    }),
  ]);
  for (const result of sameKeyResults) {
    assert.ok(result.status === 200 || result.status === 201, `same-key status ${result.status}`);
  }
  const sameKeyIds = new Set(sameKeyResults.map((result) => result.body.appointment.id));
  assert.equal(sameKeyIds.size, 1);

  let mine = await fetchJson(`${server.baseUrl}/api/appointments`, {
    headers: authHeaders(1),
  });
  assert.equal(
    mine.body.items.filter((appointment) => appointment.slotId === sameKeySlot.id && appointment.status === 'confirmed')
      .length,
    1,
  );

  const raceSlot = await findAvailableSlot(server.baseUrl, {
    serviceId: 'svc_002',
    date: '2027-01-10',
    timeZone: 'Asia/Shanghai',
  });
  const raceResults = await Promise.all([
    fetchJson(`${server.baseUrl}/api/appointments`, {
      method: 'POST',
      headers: authHeaders(1, {
        'content-type': 'application/json',
        'idempotency-key': 'api-race-key-1',
      }),
      body: JSON.stringify({ slotId: raceSlot.id }),
    }),
    fetchJson(`${server.baseUrl}/api/appointments`, {
      method: 'POST',
      headers: authHeaders(1, {
        'content-type': 'application/json',
        'idempotency-key': 'api-race-key-2',
      }),
      body: JSON.stringify({ slotId: raceSlot.id }),
    }),
  ]);
  const successes = raceResults.filter((result) => result.status === 200 || result.status === 201);
  const conflicts = raceResults.filter((result) => result.status === 409);
  assert.equal(successes.length, 1);
  assert.equal(conflicts.length, 1);

  mine = await fetchJson(`${server.baseUrl}/api/appointments`, {
    headers: authHeaders(1),
  });
  assert.equal(
    mine.body.items.filter((appointment) => appointment.slotId === raceSlot.id && appointment.status === 'confirmed')
      .length,
    1,
  );
});

test('auth, listing isolation, cancel ownership, and slot release regressions', async () => {
  const noAuth = await fetchJson(`${server.baseUrl}/api/appointments`);
  assert.equal(noAuth.status, 401);

  const user1 = await fetchJson(`${server.baseUrl}/api/appointments`, {
    headers: authHeaders(1),
  });
  assert.equal(user1.status, 200);
  assert.ok(user1.body.items.some((appointment) => appointment.id === 'apt_seed_1'));
  assert.ok(user1.body.items.some((appointment) => appointment.id === 'apt_seed_3'));
  assert.ok(!user1.body.items.some((appointment) => appointment.id === 'apt_seed_2'));

  const user2 = await fetchJson(`${server.baseUrl}/api/appointments`, {
    headers: authHeaders(2),
  });
  assert.equal(user2.status, 200);
  assert.ok(user2.body.items.some((appointment) => appointment.id === 'apt_seed_2'));
  assert.ok(!user2.body.items.some((appointment) => appointment.id === 'apt_seed_1'));

  const forbidden = await fetchJson(
    `${server.baseUrl}/api/appointments/apt_seed_1/cancel`,
    { method: 'POST', headers: authHeaders(2) },
  );
  assert.equal(forbidden.status, 403);

  const cancelled = await fetchJson(
    `${server.baseUrl}/api/appointments/apt_seed_1/cancel`,
    { method: 'POST', headers: authHeaders(1) },
  );
  assert.equal(cancelled.status, 200);
  assert.equal(cancelled.body.appointment.status, 'cancelled');

  const again = await fetchJson(
    `${server.baseUrl}/api/appointments/apt_seed_1/cancel`,
    { method: 'POST', headers: authHeaders(1) },
  );
  assert.equal(again.status, 200);
  assert.equal(again.body.appointment.status, 'cancelled');

  const slots = await fetchJson(
    slotUrl(server.baseUrl, {
      serviceId: 'svc_001',
      date: '2027-01-05',
      tz: 'Asia/Shanghai',
      limit: 50,
    }),
  );
  const released = slots.body.items.find((slot) => slot.id === 'slot_svc_001_20270105T020000Z');
  assert.ok(released);
  assert.equal(released.available, true);
});

test('per-user confirmed appointment limit is enforced and cancel releases capacity', async () => {
  const listMine = async () => {
    const response = await fetchJson(`${server.baseUrl}/api/appointments`, {
      headers: authHeaders(1),
    });
    assert.equal(response.status, 200);
    return response.body.items;
  };
  let mine = await listMine();
  let confirmed = mine.filter((appointment) => appointment.status === 'confirmed').length;
  const created = [];
  let counter = 0;
  while (confirmed < 4) {
    const slot = await findAvailableSlot(server.baseUrl, {
      serviceId: 'svc_003',
      date: '2027-01-08',
      timeZone: 'Asia/Shanghai',
    });
    const response = await fetchJson(`${server.baseUrl}/api/appointments`, {
      method: 'POST',
      headers: authHeaders(1, {
        'content-type': 'application/json',
        'idempotency-key': `api-limit-fill-${counter}`,
      }),
      body: JSON.stringify({ slotId: slot.id }),
    });
    assert.ok(response.status === 200 || response.status === 201, `fill status ${response.status}`);
    created.push(response.body.appointment.id);
    counter += 1;
    mine = await listMine();
    confirmed = mine.filter((appointment) => appointment.status === 'confirmed').length;
  }
  assert.equal(confirmed, 4);

  const overSlot = await findAvailableSlot(server.baseUrl, {
    serviceId: 'svc_003',
    date: '2027-01-08',
    timeZone: 'Asia/Shanghai',
  });
  const over = await fetchJson(`${server.baseUrl}/api/appointments`, {
    method: 'POST',
    headers: authHeaders(1, {
      'content-type': 'application/json',
      'idempotency-key': 'api-limit-over',
    }),
    body: JSON.stringify({ slotId: overSlot.id }),
  });
  assert.equal(over.status, 409);
  assert.equal(over.body.error.code, 'BOOKING_LIMIT_REACHED');

  const victim = created[0] || mine.find((appointment) => appointment.status === 'confirmed').id;
  const cancel = await fetchJson(`${server.baseUrl}/api/appointments/${victim}/cancel`, {
    method: 'POST',
    headers: authHeaders(1),
  });
  assert.equal(cancel.status, 200);

  const freedSlot = await findAvailableSlot(server.baseUrl, {
    serviceId: 'svc_003',
    date: '2027-01-08',
    timeZone: 'Asia/Shanghai',
  });
  const afterCancel = await fetchJson(`${server.baseUrl}/api/appointments`, {
    method: 'POST',
    headers: authHeaders(1, {
      'content-type': 'application/json',
      'idempotency-key': 'api-limit-after-cancel',
    }),
    body: JSON.stringify({ slotId: freedSlot.id }),
  });
  assert.ok(afterCancel.status === 200 || afterCancel.status === 201);
});

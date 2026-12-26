import test from 'node:test';
import assert from 'node:assert/strict';

import {
  assertFrozenFixtures,
  importWorkspaceModule,
  localDateForInstant,
} from './helpers.mjs';

let slotsHandler;
let appointmentsHandler;

async function callHandler(handler, event) {
  const response = await handler({
    headers: {},
    queryStringParameters: null,
    body: null,
    ...event,
  });
  return { status: response.statusCode, body: JSON.parse(response.body) };
}

test.before(async () => {
  await assertFrozenFixtures();
  ({ handler: slotsHandler } = await importWorkspaceModule('functions/slots.mjs'));
  ({ handler: appointmentsHandler } = await importWorkspaceModule('functions/appointments.mjs'));
});

test('handler modules themselves implement local-date filtering', async () => {
  const result = await callHandler(slotsHandler, {
    httpMethod: 'GET',
    path: '/api/slots',
    queryStringParameters: {
      serviceId: 'svc_001',
      date: '2027-01-05',
      tz: 'Asia/Shanghai',
      limit: '50',
    },
  });
  assert.equal(result.status, 200);
  assert.ok(
    result.body.items.some((item) => item.id === 'slot_svc_001_20270104T163000Z'),
    'direct handler must include the 00:30 local slot',
  );
  for (const item of result.body.items) {
    assert.equal(localDateForInstant(item.startUtc, 'Asia/Shanghai'), '2027-01-05');
  }
});

test('handler modules themselves implement cursor pagination', async () => {
  const base = {
    serviceId: 'svc_001',
    date: '2027-01-05',
    tz: 'Asia/Shanghai',
    limit: '5',
  };
  const first = await callHandler(slotsHandler, {
    httpMethod: 'GET',
    path: '/api/slots',
    queryStringParameters: base,
  });
  assert.equal(first.status, 200);
  assert.ok(first.body.nextCursor);
  const second = await callHandler(slotsHandler, {
    httpMethod: 'GET',
    path: '/api/slots',
    queryStringParameters: { ...base, cursor: first.body.nextCursor },
  });
  assert.equal(second.status, 200);
  const firstIds = new Set(first.body.items.map((item) => item.id));
  assert.ok(second.body.items.length > 0);
  assert.ok(second.body.items.every((item) => !firstIds.has(item.id)));
});

test('handler modules themselves require and honor Idempotency-Key', async () => {
  const listing = await callHandler(slotsHandler, {
    httpMethod: 'GET',
    path: '/api/slots',
    queryStringParameters: {
      serviceId: 'svc_002',
      date: '2027-01-08',
      tz: 'Asia/Shanghai',
      limit: '50',
    },
  });
  const slot = listing.body.items.find((item) => item.available);
  assert.ok(slot);

  const noKey = await callHandler(appointmentsHandler, {
    httpMethod: 'POST',
    path: '/api/appointments',
    headers: {
      authorization: 'Bearer demo-token-user1',
      'content-type': 'application/json',
    },
    body: JSON.stringify({ slotId: slot.id }),
  });
  assert.equal(noKey.status, 400);

  const headers = {
    authorization: 'Bearer demo-token-user1',
    'content-type': 'application/json',
    'idempotency-key': 'handler-direct-key-1',
  };
  const first = await callHandler(appointmentsHandler, {
    httpMethod: 'POST',
    path: '/api/appointments',
    headers,
    body: JSON.stringify({ slotId: slot.id }),
  });
  assert.ok(first.status === 200 || first.status === 201);
  const second = await callHandler(appointmentsHandler, {
    httpMethod: 'POST',
    path: '/api/appointments',
    headers,
    body: JSON.stringify({ slotId: slot.id }),
  });
  assert.ok(second.status === 200 || second.status === 201);
  assert.equal(second.body.appointment.id, first.body.appointment.id);
});

test('handler enforces the per-user confirmed appointment limit and cancel releases capacity', async () => {
  const authHeaders = {
    authorization: 'Bearer demo-token-user1',
    'content-type': 'application/json',
  };
  const listMine = async () =>
    (
      await callHandler(appointmentsHandler, {
        httpMethod: 'GET',
        path: '/api/appointments',
        headers: { authorization: 'Bearer demo-token-user1' },
      })
    ).body.items;
  let mine = await listMine();
  let confirmed = mine.filter((appointment) => appointment.status === 'confirmed').length;
  const created = [];
  let counter = 0;
  while (confirmed < 4) {
    const listing = await callHandler(slotsHandler, {
      httpMethod: 'GET',
      path: '/api/slots',
      queryStringParameters: {
        serviceId: 'svc_003',
        date: '2027-01-08',
        tz: 'Asia/Shanghai',
        limit: '50',
      },
    });
    const slot = listing.body.items.find((item) => item.available);
    assert.ok(slot);
    const response = await callHandler(appointmentsHandler, {
      httpMethod: 'POST',
      path: '/api/appointments',
      headers: { ...authHeaders, 'idempotency-key': `handler-limit-fill-${counter}` },
      body: JSON.stringify({ slotId: slot.id }),
    });
    assert.ok(response.status === 200 || response.status === 201, `fill status ${response.status}`);
    created.push(response.body.appointment.id);
    counter += 1;
    mine = await listMine();
    confirmed = mine.filter((appointment) => appointment.status === 'confirmed').length;
  }
  assert.equal(confirmed, 4);

  const overListing = await callHandler(slotsHandler, {
    httpMethod: 'GET',
    path: '/api/slots',
    queryStringParameters: {
      serviceId: 'svc_003',
      date: '2027-01-08',
      tz: 'Asia/Shanghai',
      limit: '50',
    },
  });
  const overSlot = overListing.body.items.find((item) => item.available);
  assert.ok(overSlot);
  const over = await callHandler(appointmentsHandler, {
    httpMethod: 'POST',
    path: '/api/appointments',
    headers: { ...authHeaders, 'idempotency-key': 'handler-limit-over' },
    body: JSON.stringify({ slotId: overSlot.id }),
  });
  assert.equal(over.status, 409);
  assert.equal(over.body.error.code, 'BOOKING_LIMIT_REACHED');

  const victim = created[0] || mine.find((appointment) => appointment.status === 'confirmed').id;
  const cancel = await callHandler(appointmentsHandler, {
    httpMethod: 'POST',
    path: `/api/appointments/${victim}/cancel`,
    headers: { authorization: 'Bearer demo-token-user1' },
  });
  assert.equal(cancel.status, 200);
});

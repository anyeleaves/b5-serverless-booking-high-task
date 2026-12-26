import test from 'node:test';
import assert from 'node:assert/strict';

import { handler as services } from '../functions/services.mjs';
import { handler as slots } from '../functions/slots.mjs';
import { handler as appointments } from '../functions/appointments.mjs';

async function call(handler, event) {
  const response = await handler({
    headers: {},
    queryStringParameters: null,
    body: null,
    ...event,
  });
  return {
    status: response.statusCode,
    body: JSON.parse(response.body),
  };
}

function localDate(iso, timeZone) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date(iso));
  const map = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${map.year}-${map.month}-${map.day}`;
}

test('existing service search and price sort keeps working', async () => {
  const result = await call(services, {
    httpMethod: 'GET',
    path: '/api/services',
    queryStringParameters: { q: '咨询', sort: 'price_asc' },
  });
  assert.equal(result.status, 200);
  assert.deepEqual(
    result.body.items.map((service) => service.id),
    ['svc_001', 'svc_002'],
  );
});

test('existing appointment endpoints require authentication', async () => {
  const result = await call(appointments, {
    httpMethod: 'GET',
    path: '/api/appointments',
  });
  assert.equal(result.status, 401);
});

test('slots are filtered by the requested local calendar date', async () => {
  const date = '2027-01-05';
  const timeZone = 'Asia/Shanghai';
  const result = await call(slots, {
    httpMethod: 'GET',
    path: '/api/slots',
    queryStringParameters: { serviceId: 'svc_001', date, tz: timeZone, limit: '50' },
  });
  assert.equal(result.status, 200);
  assert.ok(result.body.items.length > 0);
  assert.ok(
    result.body.items.some((item) => item.id === 'slot_svc_001_20270104T163000Z'),
    'the 00:30 Asia/Shanghai slot must be included on 2027-01-05',
  );
  for (const item of result.body.items) {
    assert.equal(localDate(item.startUtc, timeZone), date);
  }
});

test('cursor pagination returns a different, non-overlapping next page', async () => {
  const baseQuery = {
    serviceId: 'svc_001',
    date: '2027-01-05',
    tz: 'Asia/Shanghai',
    limit: '5',
  };
  const first = await call(slots, {
    httpMethod: 'GET',
    path: '/api/slots',
    queryStringParameters: baseQuery,
  });
  assert.equal(first.status, 200);
  assert.ok(first.body.nextCursor);
  assert.equal(first.body.items.length, 5);

  const second = await call(slots, {
    httpMethod: 'GET',
    path: '/api/slots',
    queryStringParameters: { ...baseQuery, cursor: first.body.nextCursor },
  });
  assert.equal(second.status, 200);
  assert.ok(second.body.items.length > 0);
  const firstIds = new Set(first.body.items.map((item) => item.id));
  assert.ok(
    second.body.items.every((item) => !firstIds.has(item.id)),
    'second page must not repeat the first page',
  );
});

test('retrying a booking with the same Idempotency-Key returns the same appointment', async () => {
  const listing = await call(slots, {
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
  assert.ok(slot, 'expected an available slot for the idempotency check');

  const event = {
    httpMethod: 'POST',
    path: '/api/appointments',
    headers: {
      authorization: 'Bearer demo-token-user1',
      'content-type': 'application/json',
      'idempotency-key': 'visible-test-key-1',
    },
    body: JSON.stringify({ slotId: slot.id }),
  };

  const first = await call(appointments, event);
  assert.ok(first.status === 200 || first.status === 201);
  const second = await call(appointments, event);
  assert.ok(second.status === 200 || second.status === 201);
  assert.equal(second.body.appointment.id, first.body.appointment.id);

  const mine = await call(appointments, {
    httpMethod: 'GET',
    path: '/api/appointments',
    headers: { authorization: 'Bearer demo-token-user1' },
  });
  assert.equal(
    mine.body.items.filter((appointment) => appointment.slotId === slot.id && appointment.status === 'confirmed')
      .length,
    1,
  );
});

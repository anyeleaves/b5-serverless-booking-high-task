import { HttpError, json, parseJsonBody, queryParam, errorResponse } from '../lib/http.mjs';
import { getAuthUser } from '../lib/auth.mjs';
import { getStore } from '../lib/store.mjs';

function enrich(store, appointment) {
  const slot = store.getSlot(appointment.slotId);
  const service = slot ? store.getService(slot.serviceId) : null;
  return {
    ...appointment,
    serviceId: slot ? slot.serviceId : null,
    serviceName: service ? service.name : null,
    startUtc: slot ? slot.startUtc : null,
    endUtc: slot ? slot.endUtc : null,
  };
}

function compareAppointments(a, b) {
  return String(a.startUtc || '').localeCompare(String(b.startUtc || '')) || a.id.localeCompare(b.id);
}

export async function handler(event) {
  try {
    const user = getAuthUser(event);
    const store = getStore();
    const method = event.httpMethod;
    const path = event.path || '';

    if (method === 'GET' && /^\/api\/appointments\/?$/.test(path)) {
      const status = queryParam(event, 'status');
      if (status !== undefined && !['confirmed', 'cancelled'].includes(status)) {
        throw new HttpError(400, 'INVALID_STATUS', 'status must be confirmed or cancelled');
      }
      const items = store
        .listAppointmentsForUser(user.id, { status })
        .map((appointment) => enrich(store, appointment))
        .sort(compareAppointments);
      return json(200, { items });
    }

    if (method === 'POST' && /^\/api\/appointments\/?$/.test(path)) {
      const body = parseJsonBody(event);
      if (typeof body.slotId !== 'string' || body.slotId.trim() === '') {
        throw new HttpError(400, 'INVALID_SLOT_ID', 'slotId is required');
      }
      const slot = store.getSlot(body.slotId);
      if (!slot) throw new HttpError(404, 'SLOT_NOT_FOUND', 'Slot not found');

      // BUG (exercise): no Idempotency-Key handling and no serialization around
      // the datastore's check-then-write sequence.
      const appointment = await store.createAppointment({ userId: user.id, slotId: slot.id });
      return json(201, { appointment: enrich(store, appointment) });
    }

    const cancelMatch = /^\/api\/appointments\/([^/]+)\/cancel\/?$/.exec(path);
    if (method === 'POST' && cancelMatch) {
      const id = decodeURIComponent(cancelMatch[1]);
      const appointment = store.cancelAppointment({ appointmentId: id, userId: user.id });
      return json(200, { appointment: enrich(store, appointment) });
    }

    throw new HttpError(404, 'NOT_FOUND', 'Unknown appointments route');
  } catch (err) {
    return errorResponse(err);
  }
}

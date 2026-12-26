import { HttpError, json, queryParam, errorResponse } from '../lib/http.mjs';
import { getStore } from '../lib/store.mjs';
import { localDateForInstant } from '../lib/time.mjs';

function compareSlots(a, b) {
  return a.startUtc.localeCompare(b.startUtc) || a.id.localeCompare(b.id);
}

function encodeCursor(slot) {
  return Buffer.from(JSON.stringify({ startUtc: slot.startUtc, id: slot.id }), 'utf8').toString('base64url');
}

export async function handler(event) {
  try {
    if (event.httpMethod !== 'GET') {
      throw new HttpError(405, 'METHOD_NOT_ALLOWED', 'Only GET is supported');
    }

    const serviceId = queryParam(event, 'serviceId');
    const date = queryParam(event, 'date');
    const timeZone = queryParam(event, 'tz');
    const cursor = queryParam(event, 'cursor'); // BUG (exercise): accepted but not applied

    if (!serviceId) throw new HttpError(400, 'MISSING_SERVICE_ID', 'serviceId is required');
    if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      throw new HttpError(400, 'INVALID_DATE', 'date must be YYYY-MM-DD');
    }
    if (!timeZone) throw new HttpError(400, 'MISSING_TIMEZONE', 'tz is required');

    const limitRaw = queryParam(event, 'limit');
    const limit = limitRaw === undefined ? 10 : Number(limitRaw);
    if (!Number.isInteger(limit) || limit < 1 || limit > 50) {
      throw new HttpError(400, 'INVALID_LIMIT', 'limit must be an integer from 1 to 50');
    }

    const store = getStore();
    if (!store.getService(serviceId)) {
      throw new HttpError(404, 'SERVICE_NOT_FOUND', 'Service not found');
    }

    const matched = store
      .slotsForService(serviceId)
      // The exercise bug: localDateForInstant currently returns the UTC date.
      .filter((slot) => localDateForInstant(slot.startUtc, timeZone) === date)
      .sort(compareSlots);

    // BUG (exercise): every request starts from the first item, so nextCursor
    // never advances the page.
    const page = matched.slice(0, limit);
    const items = page.map((slot) => ({
      id: slot.id,
      serviceId: slot.serviceId,
      startUtc: slot.startUtc,
      endUtc: slot.endUtc,
      available: store.isSlotAvailable(slot.id),
    }));
    const nextCursor = matched.length > limit && page.length > 0 ? encodeCursor(page[page.length - 1]) : null;

    return json(200, { items, nextCursor });
  } catch (err) {
    return errorResponse(err);
  }
}

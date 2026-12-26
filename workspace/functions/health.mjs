import { HttpError, json, errorResponse } from '../lib/http.mjs';

export async function handler(event) {
  try {
    if (event.httpMethod !== 'GET') {
      throw new HttpError(405, 'METHOD_NOT_ALLOWED', 'Only GET is supported');
    }
    return json(200, { ok: true, service: 'booking-api' });
  } catch (err) {
    return errorResponse(err);
  }
}

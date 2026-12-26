// Browser/Node-friendly API client for the demo booking service.
// The page uses this module; tests can inject a fake fetch implementation.

export class ApiError extends Error {
  constructor(message, status, code, payload) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.payload = payload;
  }
}

function joinUrl(baseUrl, path) {
  if (!baseUrl) return path;
  return `${baseUrl.replace(/\/$/, '')}${path}`;
}

export function createApiClient({ baseUrl = '', fetchImpl = globalThis.fetch } = {}) {
  async function request(path, options = {}) {
    let response;
    try {
      response = await fetchImpl(joinUrl(baseUrl, path), options);
    } catch (err) {
      // Preserve the network failure as a non-API error. The page treats it as retriable.
      throw err;
    }

    let payload = null;
    try {
      payload = await response.json();
    } catch {
      payload = null;
    }

    if (!response.ok) {
      const error = payload && typeof payload === 'object' && payload.error ? payload.error : {};
      throw new ApiError(
        error.message || response.statusText || 'Request failed',
        response.status,
        error.code || 'HTTP_ERROR',
        payload,
      );
    }
    return payload;
  }

  return {
    async listServices({ q, sort } = {}) {
      const params = new URLSearchParams();
      if (q) params.set('q', q);
      if (sort) params.set('sort', sort);
      const qs = params.toString();
      return request(`/api/services${qs ? `?${qs}` : ''}`);
    },

    async listSlots({ serviceId, date, tz, cursor, limit } = {}) {
      const params = new URLSearchParams();
      params.set('serviceId', serviceId);
      // BUG (exercise): converts the user's local calendar date to a UTC date.
      const utcDate = new Date(`${date}T00:00:00`).toISOString().slice(0, 10);
      params.set('date', utcDate);
      params.set('tz', tz);
      if (limit !== undefined) params.set('limit', String(limit));
      // BUG (exercise): the cursor is not forwarded to the API.
      return request(`/api/slots?${params.toString()}`);
    },

    async createAppointment({ slotId, token, idempotencyKey }) {
      const headers = {
        'content-type': 'application/json',
        authorization: `Bearer ${token}`,
      };
      if (idempotencyKey) headers['idempotency-key'] = idempotencyKey;
      return request('/api/appointments', {
        method: 'POST',
        headers,
        body: JSON.stringify({ slotId }),
      });
    },

    async listAppointments({ token, status } = {}) {
      const params = new URLSearchParams();
      if (status) params.set('status', status);
      const qs = params.toString();
      return request(`/api/appointments${qs ? `?${qs}` : ''}`, {
        headers: { authorization: `Bearer ${token}` },
      });
    },

    async cancelAppointment({ id, token }) {
      return request(`/api/appointments/${encodeURIComponent(id)}/cancel`, {
        method: 'POST',
        headers: { authorization: `Bearer ${token}` },
      });
    },
  };
}

export class HttpError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export function getHeader(event, name) {
  const headers = event?.headers || {};
  const wanted = String(name).toLowerCase();
  for (const key of Object.keys(headers)) {
    if (key.toLowerCase() === wanted) {
      const value = headers[key];
      return Array.isArray(value) ? value[0] : value;
    }
  }
  return undefined;
}

export function queryParam(event, name) {
  const params = event?.queryStringParameters || {};
  const value = params[name];
  if (Array.isArray(value)) return value[0];
  return value === undefined || value === null ? undefined : String(value);
}

export function parseJsonBody(event) {
  if (!event || event.body === undefined || event.body === null || event.body === '') {
    throw new HttpError(400, 'INVALID_BODY', 'Request body is required');
  }
  let parsed;
  try {
    parsed = JSON.parse(event.body);
  } catch {
    throw new HttpError(400, 'INVALID_JSON', 'Request body must be valid JSON');
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new HttpError(400, 'INVALID_BODY', 'Request body must be a JSON object');
  }
  return parsed;
}

export function json(statusCode, body, extraHeaders = {}) {
  return {
    statusCode,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      ...extraHeaders,
    },
    body: JSON.stringify(body),
  };
}

export function errorResponse(err) {
  if (err && Number.isInteger(err.status) && typeof err.code === 'string') {
    return json(err.status, { error: { code: err.code, message: err.message || 'Request failed' } });
  }
  console.error('Unhandled error:', err);
  return json(500, { error: { code: 'INTERNAL_ERROR', message: 'Internal server error' } });
}

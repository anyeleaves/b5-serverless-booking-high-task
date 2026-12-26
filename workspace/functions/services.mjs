import { HttpError, json, queryParam, errorResponse } from '../lib/http.mjs';
import { getStore } from '../lib/store.mjs';

const ALLOWED_SORTS = new Set(['name_asc', 'name_desc', 'price_asc', 'price_desc']);

export async function handler(event) {
  try {
    if (event.httpMethod !== 'GET') {
      throw new HttpError(405, 'METHOD_NOT_ALLOWED', 'Only GET is supported');
    }
    const q = queryParam(event, 'q') || '';
    const sort = queryParam(event, 'sort') || 'name_asc';
    if (!ALLOWED_SORTS.has(sort)) {
      throw new HttpError(400, 'INVALID_SORT', 'sort must be one of name_asc, name_desc, price_asc, price_desc');
    }
    const items = getStore().listServices({ q, sort });
    return json(200, { items });
  } catch (err) {
    return errorResponse(err);
  }
}

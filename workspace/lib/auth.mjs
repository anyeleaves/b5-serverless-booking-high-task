import { getHeader, HttpError } from './http.mjs';
import { getStore } from './store.mjs';

export function getAuthUser(event) {
  const authorization = getHeader(event, 'authorization');
  if (typeof authorization !== 'string') {
    throw new HttpError(401, 'UNAUTHORIZED', 'Missing or invalid bearer token');
  }
  const match = /^Bearer\s+(.+)$/i.exec(authorization.trim());
  if (!match) throw new HttpError(401, 'UNAUTHORIZED', 'Missing or invalid bearer token');
  const user = getStore().findUserByToken(match[1].trim());
  if (!user) throw new HttpError(401, 'UNAUTHORIZED', 'Missing or invalid bearer token');
  return user;
}

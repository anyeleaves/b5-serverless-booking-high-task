import path from 'node:path';
import { pathToFileURL } from 'node:url';

const workspaceDir = process.env.WORKSPACE_DIR;
if (!workspaceDir) throw new Error('WORKSPACE_DIR is required');

const { createApiClient } = await import(
  pathToFileURL(path.join(workspaceDir, 'public/api-client.mjs')).href
);

const calls = [];
const fetchImpl = async (url) => {
  calls.push(String(url));
  return {
    ok: true,
    status: 200,
    json: async () => ({ items: [], nextCursor: null }),
  };
};

const client = createApiClient({ baseUrl: 'http://example.test', fetchImpl });
await client.listSlots({
  serviceId: 'svc_001',
  date: '2027-01-05',
  tz: 'Asia/Shanghai',
  cursor: 'CUR123',
  limit: 5,
});

console.log(JSON.stringify({ url: calls[0] }));

// Thin local adapter: HTTP -> API-Gateway-like event -> serverless handler.
// Keep business logic in functions/*.mjs; this file only wires requests and
// serves the static page from public/.
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { handler as health } from '../functions/health.mjs';
import { handler as services } from '../functions/services.mjs';
import { handler as slots } from '../functions/slots.mjs';
import { handler as appointments } from '../functions/appointments.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const publicDir = path.resolve(here, '../public');

const routes = [
  { prefix: '/api/health', handler: health },
  { prefix: '/api/services', handler: services },
  { prefix: '/api/slots', handler: slots },
  { prefix: '/api/appointments', handler: appointments },
];

const mimeTypes = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host || '127.0.0.1'}`);

    if (url.pathname.startsWith('/api/')) {
      const route = routes.find(
        (candidate) =>
          url.pathname === candidate.prefix || url.pathname.startsWith(`${candidate.prefix}/`),
      );
      if (!route) {
        res.writeHead(404, { 'content-type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ error: { code: 'NOT_FOUND', message: 'API route not found' } }));
        return;
      }

      const body = await readBody(req);
      const query = Object.fromEntries(url.searchParams.entries());
      const cancelMatch = /^\/api\/appointments\/([^/]+)\/cancel\/?$/.exec(url.pathname);
      const event = {
        httpMethod: req.method,
        path: url.pathname,
        headers: req.headers,
        queryStringParameters: Object.keys(query).length > 0 ? query : null,
        pathParameters: cancelMatch ? { id: decodeURIComponent(cancelMatch[1]) } : null,
        body: body.length > 0 ? body : null,
        isBase64Encoded: false,
      };

      const result = await route.handler(event, {});
      res.writeHead(result?.statusCode || 500, result?.headers || {});
      res.end(result?.body ?? '');
      return;
    }

    const relative = decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname);
    const filePath = path.resolve(publicDir, `.${relative}`);
    if (filePath !== publicDir && !filePath.startsWith(`${publicDir}${path.sep}`)) {
      res.writeHead(403);
      res.end('Forbidden');
      return;
    }

    try {
      const data = await readFile(filePath);
      res.writeHead(200, {
        'content-type': mimeTypes[path.extname(filePath).toLowerCase()] || 'application/octet-stream',
        'cache-control': 'no-store',
      });
      res.end(data);
    } catch {
      res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
      res.end('Not found');
    }
  } catch (err) {
    console.error('dev-server request error:', err);
    res.writeHead(500, { 'content-type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ error: { code: 'INTERNAL_ERROR', message: 'Internal server error' } }));
  }
});

const port = Number(process.env.PORT || 3000);
server.listen(port, '127.0.0.1', () => {
  const address = server.address();
  const actualPort = typeof address === 'object' && address ? address.port : port;
  console.log(`DEV_SERVER_READY ${actualPort}`);
});

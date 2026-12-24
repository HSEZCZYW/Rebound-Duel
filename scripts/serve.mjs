import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const PROJECT_ROOT = path.resolve(path.dirname(__filename), '..');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8'
};

function sendText(res, status, text) {
  const body = Buffer.from(text, 'utf8');
  res.writeHead(status, {
    'Content-Type': 'text/plain; charset=utf-8',
    'Content-Length': body.length,
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff'
  });
  res.end(body);
}

/**
 * 零依赖静态文件服务器。只读取 rootDir 内的普通文件，阻止路径穿越。
 */
export function createStaticServer({ rootDir = PROJECT_ROOT, host = '127.0.0.1' } = {}) {
  const root = path.resolve(rootDir);
  const server = http.createServer((req, res) => {
    try {
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        res.setHeader('Allow', 'GET, HEAD');
        sendText(res, 405, 'Method Not Allowed');
        return;
      }
      const rawUrl = req.url || '/';
      const rawPath = rawUrl.split('?')[0].split('#')[0];
      let decodedPath;
      try {
        decodedPath = decodeURIComponent(rawPath);
      } catch {
        sendText(res, 400, 'Bad Request');
        return;
      }
      if (decodedPath.includes('\0')) {
        sendText(res, 400, 'Bad Request');
        return;
      }
      // 先于 URL 规范化检查 .. 段，编码的 %2e%2e / %2f / %5c 也不能绕过。
      const rawSegments = decodedPath.split(/[\\/]+/);
      if (rawSegments.some((segment) => segment === '..')) {
        sendText(res, 403, 'Forbidden');
        return;
      }
      let pathname = decodedPath.replaceAll('\\', '/');
      if (!pathname.startsWith('/')) pathname = `/${pathname}`;
      if (pathname === '/' || pathname === '') pathname = '/index.html';
      const relative = pathname.replace(/^[/\\]+/, '');
      const filePath = path.resolve(root, relative);
      if (filePath !== root && !filePath.startsWith(root + path.sep)) {
        sendText(res, 403, 'Forbidden');
        return;
      }
      let stat;
      try {
        stat = fs.statSync(filePath);
      } catch {
        sendText(res, 404, 'Not Found');
        return;
      }
      if (!stat.isFile()) {
        sendText(res, 404, 'Not Found');
        return;
      }
      const ext = path.extname(filePath).toLowerCase();
      const type = MIME_TYPES[ext] || 'application/octet-stream';
      res.writeHead(200, {
        'Content-Type': type,
        'Content-Length': stat.size,
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
        'Referrer-Policy': 'no-referrer'
      });
      if (req.method === 'HEAD') {
        res.end();
        return;
      }
      const stream = fs.createReadStream(filePath);
      stream.on('error', () => {
        if (!res.headersSent) sendText(res, 500, 'Internal Server Error');
        else res.destroy();
      });
      stream.pipe(res);
    } catch {
      if (!res.headersSent) sendText(res, 500, 'Internal Server Error');
      else res.destroy();
    }
  });
  return server;
}

export async function startStaticServer({ rootDir = PROJECT_ROOT, port = 0, host = '127.0.0.1' } = {}) {
  const server = createStaticServer({ rootDir, host });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => {
      server.off('error', reject);
      resolve();
    });
  });
  const address = server.address();
  const actualPort = typeof address === 'object' && address ? address.port : port;
  return {
    server,
    port: actualPort,
    host,
    url: `http://${host}:${actualPort}/`,
    close: () => new Promise((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())))
  };
}

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token === '--dir') args.dir = argv[++i];
    else if (token === '--port') args.port = argv[++i];
    else if (token === '--host') args.host = argv[++i];
  }
  return args;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === __filename;
if (isMain) {
  const args = parseArgs(process.argv.slice(2));
  const port = Number(args.port ?? process.env.PORT ?? 5173);
  const host = args.host ?? process.env.HOST ?? '127.0.0.1';
  const rootDir = args.dir ? path.resolve(process.cwd(), args.dir) : PROJECT_ROOT;
  try {
    const instance = await startStaticServer({ rootDir, port, host });
    console.log(`[BALL] serving ${rootDir}`);
    console.log(`[BALL] ${instance.url}`);
    const stop = async () => {
      await instance.close();
      process.exit(0);
    };
    process.on('SIGINT', stop);
    process.on('SIGTERM', stop);
  } catch (error) {
    console.error(`[BALL] failed to start server on ${host}:${port}: ${error.message}`);
    process.exitCode = 1;
  }
}

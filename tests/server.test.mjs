import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startStaticServer } from '../scripts/serve.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function rawRequest({ host, port, method = 'GET', requestPath }) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host, port, method, path: requestPath }, (res) => {
      const chunks = [];
      res.on('data', (chunk) => chunks.push(chunk));
      res.on('end', () => {
        resolve({
          status: res.statusCode,
          headers: res.headers,
          body: Buffer.concat(chunks).toString('utf8')
        });
      });
    });
    req.on('error', reject);
    req.end();
  });
}

test('开发静态服务器：首页、脚本、样式与配置均可访问，MIME 与安全头正确', async (t) => {
  const server = await startStaticServer({ rootDir: ROOT, port: 0, host: '127.0.0.1' });
  t.after(() => server.close());
  assert.equal(server.server.address().address, '127.0.0.1', '只监听本机回环地址');
  assert.match(server.url, /^http:\/\/127\.0\.0\.1:\d+\/$/);

  const home = await fetch(server.url);
  assert.equal(home.status, 200);
  assert.match(home.headers.get('content-type'), /^text\/html/);
  assert.equal(home.headers.get('x-content-type-options'), 'nosniff');
  const html = await home.text();
  assert.match(html, /<title>弹斗场 · Rebound Duel<\/title>/);
  assert.match(html, /id="arena-canvas"/);
  assert.match(html, /src="\.\/src\/main\.js"/);
  assert.match(html, /href="\.\/styles\.css"/);
  assert.equal(Number(home.headers.get('content-length')), Buffer.byteLength(html));

  const main = await fetch(`${server.url}src/main.js`);
  assert.equal(main.status, 200);
  assert.match(main.headers.get('content-type'), /^text\/javascript/);
  assert.match(await main.text(), /ArenaApp/);

  const css = await fetch(`${server.url}styles.css`);
  assert.equal(css.status, 200);
  assert.match(css.headers.get('content-type'), /^text\/css/);
  assert.match(await css.text(), /\.result-overlay/);

  const config = await fetch(`${server.url}src/config/defaults.js`);
  assert.equal(config.status, 200);
  assert.match(await config.text(), /fangLength/);

  const head = await rawRequest({ host: server.host, port: server.port, method: 'HEAD', requestPath: '/' });
  assert.equal(head.status, 200);
  assert.equal(head.body, '', 'HEAD 不返回正文');
  assert.ok(Number(head.headers['content-length']) > 1000);
});

test('静态服务器：404 / 405 与目录穿越防护', async (t) => {
  const server = await startStaticServer({ rootDir: ROOT, port: 0, host: '127.0.0.1' });
  t.after(() => server.close());

  const missing = await fetch(`${server.url}does-not-exist.js`);
  assert.equal(missing.status, 404);
  assert.equal(await missing.text(), 'Not Found');

  const post = await rawRequest({ host: server.host, port: server.port, method: 'POST', requestPath: '/' });
  assert.equal(post.status, 405);
  assert.equal(post.headers.allow, 'GET, HEAD');

  // 目录本身不是文件
  const dir = await rawRequest({ host: server.host, port: server.port, requestPath: '/src/' });
  assert.equal(dir.status, 404);

  // 使用原始 HTTP 路径测试编码后的目录穿越（fetch 会先规范化 ..，因此用 http.request）
  for (const requestPath of [
    '/%2e%2e/%2e%2e/package.json',
    '/..%2f..%2fpackage.json',
    '/src/%2e%2e/%2e%2e/package.json'
  ]) {
    const res = await rawRequest({ host: server.host, port: server.port, requestPath });
    assert.equal(res.status, 403, `${requestPath} 应被拒绝`);
    assert.equal(res.body, 'Forbidden');
    assert.equal(res.body.includes('ball-auto-arena'), false, '不得泄露项目外文件内容');
  }

  // 非法百分号编码与空字节
  const badEncoding = await rawRequest({ host: server.host, port: server.port, requestPath: '/%E0%A4%A' });
  assert.equal(badEncoding.status, 400);
  const nullByte = await rawRequest({ host: server.host, port: server.port, requestPath: '/index.html%00.js' });
  assert.equal(nullByte.status, 400);
});

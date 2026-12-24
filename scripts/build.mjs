import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const PROJECT_ROOT = path.resolve(path.dirname(__filename), '..');
const DIST = path.join(PROJECT_ROOT, 'dist');

const COPY_ENTRIES = ['index.html', 'styles.css', 'src'];

function assertInsideProject(target, label) {
  const resolved = path.resolve(target);
  if (resolved !== PROJECT_ROOT && !resolved.startsWith(PROJECT_ROOT + path.sep)) {
    throw new Error(`${label} 越出项目目录：${resolved}`);
  }
  return resolved;
}

async function listFiles(dir, base = dir) {
  const out = [];
  const entries = await fsp.readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...(await listFiles(full, base)));
    else if (entry.isFile()) out.push(path.relative(base, full));
  }
  return out;
}

const IMPORT_RE = /(?:from\s*|import\s*\(\s*)['"](\.{1,2}\/[^'"]+)['"]/g;

async function validateImports(files) {
  const missing = [];
  for (const rel of files) {
    if (!rel.endsWith('.js') && !rel.endsWith('.mjs')) continue;
    const full = path.join(DIST, rel);
    const source = await fsp.readFile(full, 'utf8');
    let match;
    IMPORT_RE.lastIndex = 0;
    while ((match = IMPORT_RE.exec(source)) !== null) {
      const spec = match[1].split('?')[0];
      const target = path.resolve(path.dirname(full), spec);
      if (!fs.existsSync(target) || !fs.statSync(target).isFile()) {
        missing.push(`${rel} -> ${spec}`);
      }
    }
  }
  if (missing.length) {
    throw new Error(`构建校验失败，以下相对导入不存在：\n  ${missing.join('\n  ')}`);
  }
  const html = await fsp.readFile(path.join(DIST, 'index.html'), 'utf8');
  for (const ref of ['./styles.css', './src/main.js']) {
    if (!html.includes(ref)) throw new Error(`index.html 未引用 ${ref}`);
    const target = path.resolve(DIST, ref);
    if (!fs.existsSync(target)) throw new Error(`index.html 引用的文件不存在：${ref}`);
  }
}

async function main() {
  assertInsideProject(DIST, 'dist');
  await fsp.rm(DIST, { recursive: true, force: true });
  await fsp.mkdir(DIST, { recursive: true });
  for (const entry of COPY_ENTRIES) {
    const source = path.join(PROJECT_ROOT, entry);
    const target = path.join(DIST, entry);
    assertInsideProject(source, entry);
    await fsp.cp(source, target, { recursive: true });
  }
  const files = await listFiles(DIST);
  await validateImports(files);
  let bytes = 0;
  for (const rel of files) bytes += (await fsp.stat(path.join(DIST, rel))).size;
  console.log(`[build] 校验通过：${files.length} 个文件，共 ${(bytes / 1024).toFixed(1)} KB`);
  console.log(`[build] 输出目录：${path.relative(PROJECT_ROOT, DIST)}`);
  console.log('[build] 启动预览：npm run preview');
}

main().catch((error) => {
  console.error(`[build] 失败：${error.message}`);
  process.exitCode = 1;
});

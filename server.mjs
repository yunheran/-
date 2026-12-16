#!/usr/bin/env node
/**
 * 取样管家 · 零依赖本地静态服务器
 *
 * 用法：
 *   node server.mjs                          → http://127.0.0.1:4173
 *   node server.mjs --host 0.0.0.0 --port 4173 → 同一 Wi-Fi 下手机也可预览（局域网 HTTP）
 *
 * 注意：Service Worker、离线安装和系统通知需要 HTTPS 或 localhost；
 * 局域网 HTTP 仅用于快速查看界面，部署到 HTTPS 后才可安装为 PWA。
 */

import http from 'node:http';
import { stat, readFile } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_PORT = 4173;

function parseArgs(argv) {
  const result = {
    port: Number(process.env.PORT) || DEFAULT_PORT,
    host: process.env.HOST || '127.0.0.1',
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if ((arg === '--port' || arg === '-p') && argv[i + 1]) {
      result.port = Number(argv[i + 1]);
      i += 1;
    } else if ((arg === '--host' || arg === '-h') && argv[i + 1]) {
      result.host = argv[i + 1];
      i += 1;
    } else if (arg === '--help') {
      result.help = true;
    }
  }
  if (!Number.isInteger(result.port) || result.port < 1 || result.port > 65535) {
    result.port = DEFAULT_PORT;
  }
  return result;
}

const options = parseArgs(process.argv.slice(2));

if (options.help) {
  console.log(`取样管家本地服务器

  node server.mjs [--port 4173] [--host 127.0.0.1]

  --port, -p   端口，默认 4173
  --host, -h   监听地址，默认 127.0.0.1；局域网预览请使用 0.0.0.0`);
  process.exit(0);
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml; charset=utf-8',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.ics': 'text/calendar; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
};

function isWithinRoot(filePath) {
  const relative = path.relative(ROOT, filePath);
  return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative));
}

function sendText(response, status, message) {
  response.writeHead(status, {
    'Content-Type': 'text/plain; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  response.end(message);
}

const server = http.createServer(async (request, response) => {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    response.writeHead(405, { Allow: 'GET, HEAD', 'Content-Type': 'text/plain; charset=utf-8' });
    response.end('Method Not Allowed');
    return;
  }

  let pathname;
  try {
    pathname = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
  } catch {
    sendText(response, 400, 'Bad Request');
    return;
  }

  let relativePath = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
  let filePath = path.resolve(ROOT, relativePath);

  if (!isWithinRoot(filePath)) {
    sendText(response, 403, 'Forbidden');
    return;
  }

  try {
    let info = await stat(filePath);
    if (info.isDirectory()) {
      filePath = path.join(filePath, 'index.html');
      relativePath = path.join(relativePath, 'index.html');
      info = await stat(filePath);
    }
    if (!info.isFile()) throw new Error('not a file');

    const extension = path.extname(filePath).toLowerCase();
    const headers = {
      'Content-Type': MIME[extension] || 'application/octet-stream',
      'Content-Length': info.size,
      'Cache-Control': 'no-cache',
      'X-Content-Type-Options': 'nosniff',
    };

    if (request.method === 'HEAD') {
      response.writeHead(200, headers);
      response.end();
      return;
    }

    const body = await readFile(filePath);
    response.writeHead(200, headers);
    response.end(body);
  } catch {
    sendText(response, 404, 'Not Found');
  }
});

function localAddresses() {
  const addresses = [];
  for (const list of Object.values(os.networkInterfaces())) {
    for (const item of list || []) {
      if (item.family === 'IPv4' && !item.internal) addresses.push(item.address);
    }
  }
  return [...new Set(addresses)];
}

server.on('error', (error) => {
  if (error.code === 'EADDRINUSE') {
    console.error(`端口 ${options.port} 已被占用，换一个端口重试：node server.mjs --port 4174`);
  } else {
    console.error(error);
  }
  process.exitCode = 1;
});

server.listen(options.port, options.host, () => {
  console.log('取样管家已启动：');
  console.log(`  本机访问   http://localhost:${options.port}`);
  if (options.host === '0.0.0.0' || options.host === '::') {
    for (const address of localAddresses()) {
      console.log(`  局域网访问 http://${address}:${options.port}`);
    }
    console.log('\n提示：局域网 HTTP 适合快速预览；如需安装到桌面/离线使用，请部署到 HTTPS。');
  } else {
    console.log('  仅本机可访问。局域网预览请加 --host 0.0.0.0');
  }
  console.log('按 Ctrl+C 停止。');
});

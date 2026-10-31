// server.js — 静态服务，监听 0.0.0.0，启动后输出本机与内网访问地址
// 用法：node server.js [端口]   默认 8814
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');

const ROOT = __dirname;
const PORT = Number(process.argv[2] || process.env.PORT || 8814);
const HOST = '0.0.0.0';
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.webp': 'image/webp', '.png': 'image/png', '.jpg': 'image/jpeg', '.json': 'application/json', '.ico': 'image/x-icon',
};

const server = http.createServer((req, res) => {
  let rel;
  try { rel = decodeURIComponent(new URL(req.url, 'http://x').pathname); } catch (e) { res.writeHead(400); return res.end(); }
  if (rel === '/') rel = '/index.html';
  const file = path.normalize(path.join(ROOT, rel));
  // 防目录穿越，且不对外暴露服务端脚本
  if (!file.startsWith(ROOT + path.sep) || path.basename(file) === 'server.js') { res.writeHead(403); return res.end('Forbidden'); }
  fs.readFile(file, (err, buf) => {
    if (err) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('Not Found'); }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(buf);
  });
});

function lanAddrs() {
  const out = [];
  for (const [name, list] of Object.entries(os.networkInterfaces())) {
    for (const a of list || []) {
      if (a.family !== 'IPv4' || a.internal) continue;
      if (/^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(a.address)) out.push({ name, ip: a.address });
    }
  }
  // 虚拟网卡排后面
  return out.sort((x, y) => /vEthernet|VMware|VirtualBox|WSL|Docker/i.test(x.name) - /vEthernet|VMware|VirtualBox|WSL|Docker/i.test(y.name));
}

server.on('error', err => {
  console.log('服务启动失败');
  console.log('失败原因：' + (err.code === 'EADDRINUSE' ? `端口 ${PORT} 已被占用` : err.message));
  console.log('建议处理：' + (err.code === 'EADDRINUSE' ? `换一个端口运行：node server.js ${PORT + 1}` : '检查 Node.js 环境与目录权限后重试'));
  process.exit(1);
});

server.listen(PORT, HOST, () => {
  const port = server.address().port;
  // 自检：确认服务确实可访问
  http.get(`http://127.0.0.1:${port}/`, r => {
    r.resume();
    if (r.statusCode !== 200) { console.log('服务启动失败\n失败原因：自检返回 ' + r.statusCode + '\n建议处理：确认 index.html 存在'); return; }
    const addrs = lanAddrs();
    console.log('服务已启动');
    console.log(`本机访问：http://localhost:${port}`);
    if (addrs.length) {
      addrs.forEach((a, i) => console.log(`内网访问：http://${a.ip}:${port}　（网卡：${a.name}${i === 0 ? '，推荐' : ''}）`));
    } else {
      console.log('内网访问：未检测到内网地址，仅本机可访问 http://localhost:' + port);
    }
    console.log(`监听地址：0.0.0.0:${port}`);
    console.log('访问说明：同一局域网设备可打开“内网访问”地址');
  }).on('error', e => console.log('服务启动失败\n失败原因：自检失败 ' + e.message + '\n建议处理：检查防火墙设置'));
});

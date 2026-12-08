#!/usr/bin/env node
/**
 * HTTPS per obrir el tracker des de l'iPhone (v5.57).
 *
 * Safari només deixa obrir la càmera en una pàgina segura (https o localhost). Aquest script
 * arrenca `next dev` (port 3001, com sempre: el PC i les tablets continuen igual) i, al davant, un
 * servidor HTTPS al port 3443 que hi passa tot (també els WebSockets del recarregat de Next i els
 * Server-Sent Events del pont del tracker). A l'iPhone: https://[IP-del-PC]:3443/tracker.
 *
 * El certificat es fa sol la primera vegada amb `openssl` (el porta Git per a Windows) i es desa a
 * `.certs/` (fora de git). És autosignat: el primer cop Safari avisa («Aquesta connexió no és
 * privada») i cal tocar «Mostra els detalls» → «visita aquest lloc web».
 *
 *   npm run dev:iphone            (next dev + HTTPS)
 *   node scripts/https-proxy.mjs --no-dev   (només l'HTTPS, si next dev ja corre)
 */
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TARGET = 3001;
const PORT = Number(process.env.HTTPS_PORT) || 3443;
const DIR = path.join(ROOT, '.certs');
const KEY = path.join(DIR, 'key.pem'), CERT = path.join(DIR, 'cert.pem');

function lanIps() {
  const out = [];
  for (const list of Object.values(os.networkInterfaces())) for (const a of list ?? []) if (a.family === 'IPv4' && !a.internal) out.push(a.address);
  return out;
}

function findOpenssl() {
  const cands = ['openssl', 'C:/Program Files/Git/usr/bin/openssl.exe', 'C:/Program Files/Git/mingw64/bin/openssl.exe', 'C:/Program Files (x86)/Git/usr/bin/openssl.exe'];
  for (const c of cands) {
    try { if (spawnSync(c, ['version'], { stdio: 'ignore' }).status === 0) return c; } catch { /* següent */ }
  }
  return null;
}

function ensureCert() {
  if (existsSync(KEY) && existsSync(CERT)) return;
  const ssl = findOpenssl();
  if (!ssl) {
    console.error('\n✖ Cal openssl per fer el certificat (ve amb Git per a Windows). Instal·la Git o posa key.pem i cert.pem a .certs/.\n');
    process.exit(1);
  }
  mkdirSync(DIR, { recursive: true });
  const san = ['DNS:localhost', 'IP:127.0.0.1', ...lanIps().map(ip => `IP:${ip}`)].join(',');
  const r = spawnSync(ssl, ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-sha256', '-days', '800',
    '-keyout', KEY, '-out', CERT, '-subj', '/CN=rpg-map-viewer', '-addext', `subjectAltName=${san}`], { stdio: 'inherit' });
  if (r.status !== 0) { console.error('\n✖ openssl no ha pogut fer el certificat.\n'); process.exit(1); }
}

ensureCert();

if (!process.argv.includes('--no-dev')) {
  const next = path.join(ROOT, 'node_modules', 'next', 'dist', 'bin', 'next');
  const child = spawn(process.execPath, [next, 'dev', '-p', String(TARGET)], { cwd: ROOT, stdio: 'inherit' });
  child.on('exit', code => process.exit(code ?? 0));
  for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => { child.kill(sig); });
}

const server = https.createServer({ key: readFileSync(KEY), cert: readFileSync(CERT) }, (req, res) => {
  const up = http.request({
    host: '127.0.0.1', port: TARGET, method: req.method, path: req.url,
    headers: { ...req.headers, 'x-forwarded-proto': 'https', 'x-forwarded-host': req.headers.host ?? '' },
  }, r => {
    res.writeHead(r.statusCode ?? 502, r.headers);
    r.pipe(res);
  });
  up.on('error', () => { if (!res.headersSent) res.writeHead(502, { 'content-type': 'text/plain; charset=utf-8' }); res.end('El servidor de l\'app (port 3001) encara no respon.'); });
  req.pipe(up);
});

// WebSockets (el recarregat en calent de Next): es passen tal qual.
server.on('upgrade', (req, socket, head) => {
  const up = net.connect(TARGET, '127.0.0.1', () => {
    const lines = [`${req.method} ${req.url} HTTP/${req.httpVersion}`];
    for (let i = 0; i < req.rawHeaders.length; i += 2) lines.push(`${req.rawHeaders[i]}: ${req.rawHeaders[i + 1]}`);
    up.write(lines.join('\r\n') + '\r\n\r\n');
    if (head?.length) up.write(head);
    socket.pipe(up).pipe(socket);
  });
  up.on('error', () => socket.destroy());
  socket.on('error', () => up.destroy());
});

server.requestTimeout = 0;
server.listen(PORT, '0.0.0.0', () => {
  const ips = lanIps();
  console.log('\n📱 Tracker a l\'iPhone (mateixa wifi):');
  for (const ip of ips) console.log(`   https://${ip}:${PORT}/tracker`);
  console.log('   (el primer cop: «Mostra els detalls» → «visita aquest lloc web»)\n');
});

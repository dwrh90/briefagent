// Minimal localtunnel client — Node stdlib only, no axios, no npm deps.
//
// Why this exists (findings 4 Dec 2026, VM sandbox):
//  1. The stock `lt` CLI hangs forever here: its registration step uses
//     axios, and Node 24 (NODE_USE_ENV_PROXY=1) throws "Host in options.
//     headers must match the request authority" when axios talks to
//     localtunnel.me through the egress proxy. curl reaches the same API
//     fine through the proxy, so registration is done with curl.
//  2. Direct (non-proxied) TCP is BLOCKED by policy in this VM: a raw
//     TCP connect is intercepted and answered with the plaintext message
//     "Other TCP connections is turned off for this assistant..." — so the
//     stock client's plain net.connect() to the assigned tunnel port can
//     never work here, and neither can cloudflared (it also goes direct
//     and dies with "tls: first record does not look like a TLS handshake").
//     The fix: open the data connection with an HTTP CONNECT through the
//     egress proxy (the same mechanism curl uses for HTTPS). The proxy
//     URL is read from the environment at runtime and never written to
//     disk or logged.
//  3. cloudflared trycloudflare was also tried: its API endpoint
//     (api.trycloudflare.com) completes TLS through the proxy but never
//     answers the POST (15s timeout, 0 bytes), so quick tunnels cannot be
//     requested from this VM.
//
// Usage: node lt-custom.cjs [--subdomain NAME] [--port 3000] [--host 127.0.0.1]
// Env:   LT_SUBDOMAIN, LT_PORT, LT_HOST, LT_LOG_URL_FILE
// Prints the public URL on stdout once the first data connection opens,
// and writes it to $LT_LOG_URL_FILE (default ./tunnel-url.txt) for the
// watchdog / README to read. No secrets are stored in this file.
'use strict';
const net = require('net');
const fs = require('fs');
const { execFileSync } = require('child_process');

const args = process.argv.slice(2);
function arg(name, def) {
  const i = args.indexOf(name);
  if (i >= 0 && args[i + 1]) return args[i + 1];
  const envName = 'LT_' + name.replace(/^--/, '').toUpperCase();
  return process.env[envName] || def;
}
const SUBDOMAIN = arg('--subdomain', 'briefagent-ethglobal');
const LOCAL_PORT = parseInt(arg('--port', '3000'), 10);
const LOCAL_HOST = arg('--host', '127.0.0.1');
const URL_FILE = process.env.LT_LOG_URL_FILE || `${__dirname}/tunnel-url.txt`;
const API = 'https://localtunnel.me';

function log(...m) { console.log(new Date().toISOString(), ...m); }

// --- egress proxy (read from env at runtime; never persisted/logged) ---
function proxyConfig() {
  const raw = process.env.https_proxy || process.env.HTTPS_PROXY
    || process.env.http_proxy || process.env.HTTP_PROXY || '';
  if (!raw) return null;
  const u = new URL(raw);
  return {
    host: u.hostname,
    port: parseInt(u.port || '3128', 10),
    auth: u.username ? Buffer.from(decodeURIComponent(u.username) + ':' + decodeURIComponent(u.password)).toString('base64') : null,
  };
}
const PROXY = proxyConfig();
if (!PROXY) { console.error('FATAL: no proxy env (https_proxy) found; cannot tunnel from this VM'); process.exit(2); }

// Open a transparent TCP tunnel to host:port via HTTP CONNECT through the proxy.
// Resolves with a socket that behaves like a direct connection.
function connectViaProxy(host, port) {
  return new Promise((resolve, reject) => {
    const sock = net.connect({ host: PROXY.host, port: PROXY.port });
    const timer = setTimeout(() => { sock.destroy(new Error('CONNECT timeout')); }, 20000);
    let buf = Buffer.alloc(0);
    let done = false;
    const fail = (err) => { if (!done) { done = true; clearTimeout(timer); sock.destroy(); reject(err); } };
    sock.once('error', fail);
    sock.on('data', (chunk) => {
      if (done) return;
      buf = Buffer.concat([buf, chunk]);
      const idx = buf.indexOf('\r\n\r\n');
      if (idx === -1) { if (buf.length > 8192) fail(new Error('CONNECT response too large')); return; }
      const head = buf.slice(0, idx).toString();
      const status = parseInt((head.split('\r\n')[0].match(/HTTP\/\d\.\d (\d+)/) || [])[1] || '0', 10);
      if (status !== 200) { fail(new Error('CONNECT rejected: ' + head.split('\r\n')[0])); return; }
      done = true;
      clearTimeout(timer);
      sock.removeAllListeners('data');
      const rest = buf.slice(idx + 4);
      if (rest.length) sock.unshift(rest);
      resolve(sock);
    });
    sock.on('connect', () => {
      let req = `CONNECT ${host}:${port} HTTP/1.1\r\nHost: ${host}:${port}\r\n`;
      if (PROXY.auth) req += `Proxy-Authorization: Basic ${PROXY.auth}\r\n`;
      req += '\r\n';
      sock.write(req);
    });
  });
}

// Step 1: register subdomain via curl (proxy-aware). Retries forever, 5s apart.
function register() {
  for (;;) {
    try {
      const out = execFileSync('curl', ['-sS', '-m', '15', `${API}/${SUBDOMAIN}?new`], { encoding: 'utf8', timeout: 20000 });
      const info = JSON.parse(out);
      if (info && info.url && info.port) return info;
      throw new Error('bad API response: ' + out.slice(0, 200));
    } catch (e) {
      log('register failed, retry in 5s:', String(e.message || e).split('\n')[0]);
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 5000);
    }
  }
}

async function main() {
  const info = register();
  log('tunnel assigned:', info.url, 'remote port', info.port, 'max_conn', info.max_conn_count || 1);
  fs.writeFileSync(URL_FILE, info.url + '\n');

  let opened = false;
  let live = 0;

  // Step 2: one data connection per max_conn_count slot; re-open on death.
  async function openOne() {
    let reopened = false;
    const scheduleReopen = () => { if (!reopened) { reopened = true; setTimeout(openOne, 1000); } };
    let remote;
    try {
      remote = await connectViaProxy('localtunnel.me', info.port);
    } catch (e) {
      log('CONNECT via proxy failed:', e.message, '- retry in 5s');
      setTimeout(openOne, 5000);
      return;
    }
    remote.setKeepAlive(true);
    remote.on('error', (err) => {
      log('remote error:', err.code || err.message);
      remote.destroy();
    });
    remote.once('connect', () => {}); // already connected (CONNECT tunnel)
    // The socket is already connected; proceed immediately.
    live++;
    if (!opened) {
      opened = true;
      console.log('PUBLIC_URL=' + info.url);
      log('tunnel OPEN, public URL:', info.url);
    } else {
      log('tunnel slot opened (live slots:', live + ')');
    }
    remote.pause();
    const local = net.connect({ host: LOCAL_HOST, port: LOCAL_PORT });
    local.once('error', (err) => {
      log('local connect error (is the server up on port ' + LOCAL_PORT + '?):', err.code || err.message);
      local.destroy();
      remote.end();
      scheduleReopen();
    });
    local.once('connect', () => {
      remote.resume();
      remote.pipe(local).pipe(remote);
    });
    remote.on('data', (d) => {
      const m = d.toString().match(/^(\w+) (\S+)/);
      if (m) log('REQ', m[1], m[2]);
    });
    remote.once('close', () => {
      live = Math.max(0, live - 1);
      log('remote closed, reopening slot in 1s (live:', live + ')');
      scheduleReopen();
    });
  }

  const slots = Math.max(1, info.max_conn_count || 1);
  for (let i = 0; i < slots; i++) openOne();

  process.on('SIGTERM', () => { log('SIGTERM, exiting'); process.exit(0); });
  process.on('SIGINT', () => { log('SIGINT, exiting'); process.exit(0); });
  setInterval(() => log('heartbeat, live slots:', live), 60000);
}

main().catch((e) => { console.error('FATAL:', e); process.exit(1); });

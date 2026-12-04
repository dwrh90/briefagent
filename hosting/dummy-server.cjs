// Dummy BriefAgent server — mimics the real contract for hosting tests.
// Real server: ~/workspace/ethglobal-agentic-markets/briefagent/ (Express + x402)
const http = require('http');
const PORT = process.env.PORT || 3000;
const server = http.createServer((req, res) => {
  const body = (obj, code = 200) => {
    res.writeHead(code, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(obj));
  };
  if (req.method === 'GET' && req.url === '/health') return body({ status: 'ok', service: 'briefagent-dummy', ts: new Date().toISOString() });
  if (req.method === 'GET' && req.url === '/.well-known/ucp') return body({ ucp: 'dummy', version: '1' });
  if (req.method === 'POST' && req.url === '/brief') {
    let d = '';
    req.on('data', c => (d += c));
    req.on('end', () => body({ brief: 'dummy brief', received: d || null }));
    return;
  }
  if (req.method === 'GET' && req.url === '/') return body({ service: 'BriefAgent (dummy)', health: '/health' });
  body({ error: 'not found' }, 404);
});
server.listen(PORT, () => console.log(`dummy listening on ${PORT}`));

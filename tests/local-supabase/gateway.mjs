// A tiny local stand-in for Supabase, used ONLY for testing.
//   /rest/v1/*               -> PostgREST (the same API layer Supabase uses)
//   /realtime/v1/websocket   -> minimal Phoenix/Realtime "broadcast" relay
//   /__ctl/...               -> test controls (simulate offline, latency)
import http from 'node:http';
import { WebSocketServer } from 'ws';

const PORT = Number(process.env.PORT || 54321);
const PGRST = { host: '127.0.0.1', port: 3001 };
const ctl = { offline: false, latency: 0, realtimeDown: false, dropReplyOnce: null };
const log = (...a) => process.env.QUIET || console.log(new Date().toISOString().slice(11, 23), ...a);

const cors = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': '*',
  'access-control-allow-methods': 'GET,POST,PATCH,DELETE,OPTIONS',
};

const server = http.createServer(async (req, res) => {
  if (req.method === 'OPTIONS') { res.writeHead(204, cors); return res.end(); }
  const url = new URL(req.url, 'http://x');

  if (url.pathname.startsWith('/__ctl/')) {
    const what = url.pathname.slice(7);
    if (what === 'offline') ctl.offline = url.searchParams.get('on') === '1';
    if (what === 'latency') ctl.latency = Number(url.searchParams.get('ms') || 0);
    // Let the server process the next call to this function, but "lose" the reply.
    if (what === 'dropreply') ctl.dropReplyOnce = url.searchParams.get('fn');
    if (what === 'realtime') {
      ctl.realtimeDown = url.searchParams.get('down') === '1';
      if (ctl.realtimeDown) for (const c of wss.clients) c.terminate();
    }
    res.writeHead(200, { ...cors, 'content-type': 'application/json' });
    return res.end(JSON.stringify(ctl));
  }

  if (ctl.offline) { log('DROP (offline)', req.url); return req.socket.destroy(); }
  if (ctl.latency) await new Promise(r => setTimeout(r, ctl.latency));

  if (url.pathname === '/realtime/v1/api/broadcast' && req.method === 'POST') {
    let body = ''; req.on('data', d => body += d);
    req.on('end', () => {
      try {
        for (const m of JSON.parse(body).messages || []) relay('realtime:' + m.topic, m.event, m.payload, null);
      } catch {}
      res.writeHead(202, cors); res.end();
    });
    return;
  }

  if (url.pathname.startsWith('/rest/v1/')) {
    const headers = { ...req.headers };
    delete headers.authorization; delete headers.host; delete headers.apikey;
    const drop = ctl.dropReplyOnce && url.pathname.endsWith('/rpc/' + ctl.dropReplyOnce);
    if (drop) ctl.dropReplyOnce = null;
    const p = http.request({ ...PGRST, method: req.method, path: req.url.slice(8), headers }, pr => {
      if (drop) { pr.resume(); pr.on('end', () => { log('DROPPED REPLY', url.pathname); req.socket.destroy(); }); return; }
      res.writeHead(pr.statusCode, { ...pr.headers, ...cors });
      pr.pipe(res);
    });
    p.on('error', e => { res.writeHead(502, cors); res.end(String(e)); });
    req.pipe(p);
    log(req.method, url.pathname.slice(8));
    return;
  }
  res.writeHead(404, cors); res.end('not found');
});

// ---- minimal Realtime (Phoenix protocol, vsn 1.0.0 + 2.0.0) ------------
const wss = new WebSocketServer({ noServer: true });
server.on('upgrade', (req, sock, head) => {
  if (ctl.offline || ctl.realtimeDown || !req.url.startsWith('/realtime/v1/websocket')) return sock.destroy();
  const vsn = new URL(req.url, 'http://x').searchParams.get('vsn') || '1.0.0';
  wss.handleUpgrade(req, sock, head, ws => { ws.vsn = vsn; ws.topics = new Map(); onConn(ws); });
});

function send(ws, join_ref, ref, topic, event, payload) {
  if (ws.readyState !== 1) return;
  if (ws.vsn === '2.0.0') ws.send(JSON.stringify([join_ref, ref, topic, event, payload]));
  else ws.send(JSON.stringify({ join_ref, ref, topic, event, payload }));
}

function relay(topic, event, payload, fromWs) {
  let n = 0;
  for (const c of wss.clients) {
    if (c === fromWs || !c.topics.has(topic)) continue;
    send(c, c.topics.get(topic), null, topic, 'broadcast', { type: 'broadcast', event, payload });
    n++;
  }
  log('RT relay', topic, event, '->', n, 'client(s)');
}

function decodeBinaryPush(buf) {
  // kind(3) joinRefLen refLen topicLen eventLen metaLen encoding | joinRef ref topic event meta payload
  const b = new Uint8Array(buf); const td = new TextDecoder();
  let o = 7; const take = n => { const s = td.decode(b.slice(o, o + n)); o += n; return s; };
  const joinRef = take(b[1]), ref = take(b[2]), topic = take(b[3]), event = take(b[4]); take(b[5]);
  const rest = td.decode(b.slice(o));
  return { joinRef, ref, topic, event, payload: b[6] === 1 ? JSON.parse(rest || '{}') : rest };
}

function onConn(ws) {
  ws.on('message', (data, isBinary) => {
    if (isBinary) {
      const m = decodeBinaryPush(data);
      relay(m.topic, m.event, m.payload, ws);
      if (m.ref) send(ws, m.joinRef, m.ref, m.topic, 'phx_reply', { status: 'ok', response: {} });
      return;
    }
    let msg = JSON.parse(data.toString());
    if (Array.isArray(msg)) { const [join_ref, ref, topic, event, payload] = msg; msg = { join_ref, ref, topic, event, payload }; }
    const { join_ref, ref, topic, event, payload } = msg;
    if (topic === 'phoenix' && event === 'heartbeat') return send(ws, null, ref, 'phoenix', 'phx_reply', { status: 'ok', response: {} });
    if (event === 'phx_join') {
      ws.topics.set(topic, join_ref || ref);
      log('RT join', topic);
      return send(ws, join_ref || ref, ref, topic, 'phx_reply', { status: 'ok', response: { postgres_changes: [] } });
    }
    if (event === 'phx_leave') { ws.topics.delete(topic); return send(ws, join_ref, ref, topic, 'phx_reply', { status: 'ok', response: {} }); }
    if (event === 'broadcast') {
      relay(topic, payload.event, payload.payload, ws);
      if (ref) send(ws, join_ref, ref, topic, 'phx_reply', { status: 'ok', response: {} });
      return;
    }
    if (ref) send(ws, join_ref, ref, topic, 'phx_reply', { status: 'ok', response: {} });
  });
}

server.listen(PORT, () => log(`local supabase gateway on http://localhost:${PORT}`));

// A tiny stand-in SIP registrar over WebSocket for the softphone reconnect check. Node's http module only:
// WebSocket handshake + text frames, and "200 OK" to every SIP REGISTER. Not a real PBX: no auth, no calls.
import http from 'node:http';
import crypto from 'node:crypto';

const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';

const encodeText = (text) => {
  const payload = Buffer.from(text, 'utf8');
  const len = payload.length;
  const head = len < 126 ? Buffer.from([0x81, len])
    : len < 65536 ? Buffer.from([0x81, 126, len >> 8, len & 0xff])
      : (() => { const b = Buffer.alloc(10); b[0] = 0x81; b[1] = 127; b.writeBigUInt64BE(BigInt(len), 2); return b; })();
  return Buffer.concat([head, payload]);
};

// Returns [frames, rest]; each frame is { opcode, text }. Client frames are always masked.
const decodeFrames = (buf) => {
  const frames = [];
  let off = 0;
  while (buf.length - off >= 2) {
    const opcode = buf[off] & 0x0f;
    let len = buf[off + 1] & 0x7f;
    let p = off + 2;
    if (len === 126) { if (buf.length - p < 2) break; len = buf.readUInt16BE(p); p += 2; }
    else if (len === 127) { if (buf.length - p < 8) break; len = Number(buf.readBigUInt64BE(p)); p += 8; }
    const masked = (buf[off + 1] & 0x80) !== 0;
    const maskLen = masked ? 4 : 0;
    if (buf.length - p < maskLen + len) break;
    const mask = masked ? buf.subarray(p, p + 4) : null;
    const data = Buffer.from(buf.subarray(p + maskLen, p + maskLen + len));
    if (mask) for (let i = 0; i < data.length; i++) data[i] ^= mask[i % 4];
    frames.push({ opcode, text: data.toString('utf8') });
    off = p + maskLen + len;
  }
  return [frames, buf.subarray(off)];
};

const headerLines = (msg, name) => msg.split('\r\n').filter((l) => l.toLowerCase().startsWith(`${name.toLowerCase()}:`));

const okFor = (request) => {
  const lines = [
    'SIP/2.0 200 OK',
    ...headerLines(request, 'Via'),
    ...headerLines(request, 'From'),
    ...headerLines(request, 'To').map((l) => (/;tag=/i.test(l) ? l : `${l};tag=fake${Date.now()}`)),
    ...headerLines(request, 'Call-ID'),
    ...headerLines(request, 'CSeq'),
    ...headerLines(request, 'Contact').map((l) => `${l};expires=300`),
    'Expires: 300',
    'Content-Length: 0',
  ];
  return `${lines.join('\r\n')}\r\n\r\n`;
};

/** Start a fake registrar. `stop()` closes every connection (the phone sees a dropped server); `start()` again
 *  on the same port brings it back. `registers` counts REGISTER requests; `open` counts live sockets. */
export function createFakeSip() {
  const sockets = new Set();
  const stats = { registers: 0, connections: 0 };
  let server = null;
  let port = 0;

  const onUpgrade = (req, socket) => {
    const key = req.headers['sec-websocket-key'];
    const accept = crypto.createHash('sha1').update(key + WS_GUID).digest('base64');
    socket.write([
      'HTTP/1.1 101 Switching Protocols', 'Upgrade: websocket', 'Connection: Upgrade',
      `Sec-WebSocket-Accept: ${accept}`, 'Sec-WebSocket-Protocol: sip', '', '',
    ].join('\r\n'));
    sockets.add(socket);
    stats.connections += 1;
    let pending = Buffer.alloc(0);
    socket.on('data', (chunk) => {
      const [frames, rest] = decodeFrames(Buffer.concat([pending, chunk]));
      pending = rest;
      for (const f of frames) {
        if (f.opcode === 0x8) { socket.end(); return; }            // close
        if (f.opcode === 0x9) { socket.write(Buffer.from([0x8a, 0])); continue; } // ping -> pong
        if (f.opcode !== 0x1) continue;
        if (/^REGISTER /.test(f.text)) { stats.registers += 1; socket.write(encodeText(okFor(f.text))); }
        else if (/^OPTIONS /.test(f.text)) socket.write(encodeText(okFor(f.text)));
      }
    });
    socket.on('close', () => sockets.delete(socket));
    socket.on('error', () => sockets.delete(socket));
  };

  const start = () => new Promise((resolve) => {
    server = http.createServer((req, res) => { res.writeHead(426); res.end(); });
    server.on('upgrade', onUpgrade);
    server.listen(port, '127.0.0.1', () => { port = server.address().port; resolve(port); });
  });
  const stop = () => new Promise((resolve) => {
    for (const s of sockets) s.destroy();
    sockets.clear();
    if (!server) { resolve(); return; }
    server.close(() => resolve());
    server = null;
  });

  return { start, stop, stats, get port() { return port; }, get open() { return sockets.size; } };
}

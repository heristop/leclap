// Serves a folder with Range and Cross-Origin-Resource-Policy: cross-origin (the builder is cross-origin isolated).
//   node serve-media.mjs <dir> <port>
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';

const [dir, port] = [process.argv[2], Number(process.argv[3])];
http
  .createServer((req, res) => {
    const file = path.join(dir, path.basename(new URL(req.url, 'http://x').pathname));
    if (!fs.existsSync(file)) return res.writeHead(404).end();
    const size = fs.statSync(file).size;
    const head = {
      'Content-Type': 'video/webm',
      'Accept-Ranges': 'bytes',
      'Cross-Origin-Resource-Policy': 'cross-origin',
      'Access-Control-Allow-Origin': '*',
    };
    const m = /bytes=(\d*)-(\d*)/.exec(req.headers.range ?? '');
    if (!m) return (res.writeHead(200, { ...head, 'Content-Length': size }), fs.createReadStream(file).pipe(res));
    const start = m[1] ? Number(m[1]) : 0;
    const end = m[2] ? Number(m[2]) : size - 1;
    res.writeHead(206, {
      ...head,
      'Content-Range': `bytes ${start}-${end}/${size}`,
      'Content-Length': end - start + 1,
    });
    fs.createReadStream(file, { start, end }).pipe(res);
  })
  .listen(port, '127.0.0.1');

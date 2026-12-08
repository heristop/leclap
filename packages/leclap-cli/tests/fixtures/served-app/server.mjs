// A tiny app server for served-app.test.ts: answers on PORT, and (with PIDS_FILE) records its own pid and a
// grandchild's, so the test can check that the whole group stops.
import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import http from 'node:http';

const grandchild = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });

if (process.env.PIDS_FILE) {
  writeFileSync(process.env.PIDS_FILE, JSON.stringify({ server: process.pid, grandchild: grandchild.pid }));
}

http.createServer((_request, response) => response.end('ok')).listen(Number(process.env.PORT), 'localhost');

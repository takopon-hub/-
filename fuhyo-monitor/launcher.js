'use strict';
// デスクトップのアイコンから呼ばれる起動役。
// すでに起動していればブラウザを開くだけ。起動していなければ、サーバーを画面に出さずに起動してからブラウザを開く。
const http = require('http');
const fs = require('fs');
const path = require('path');
const { spawn, spawnSync } = require('child_process');
const { dataDir, loadSettings } = require('./lib/config');

const port = loadSettings().port;
const url = `http://localhost:${port}/`;

function ping() {
  return new Promise((resolve) => {
    const req = http.get(`http://127.0.0.1:${port}/api/summary`, { headers: { host: `localhost:${port}` }, timeout: 1500 }, (res) => {
      let body = '';
      res.on('data', (c) => (body += c));
      res.on('end', () => {
        try {
          resolve(JSON.parse(body).version !== undefined);
        } catch {
          resolve(false);
        }
      });
    });
    req.on('error', () => resolve(false));
    req.on('timeout', () => {
      req.destroy();
      resolve(false);
    });
  });
}

function openBrowser() {
  const cmd = process.platform === 'win32' ? 'explorer.exe' : process.platform === 'darwin' ? 'open' : 'xdg-open';
  const child = spawn(cmd, [url], { detached: true, stdio: 'ignore' });
  child.on('error', () => console.log(`ブラウザで ${url} を開いてください`));
  child.unref();
}

// 失敗したときは、黒い画面が見えなくても分かるようにメッセージ窓で知らせる
function showError(message) {
  console.error(message);
  if (process.platform !== 'win32') return;
  const ps = `Add-Type -AssemblyName PresentationFramework; [System.Windows.MessageBox]::Show('${message.replace(/'/g, "''")}', '風評モニター') | Out-Null`;
  spawnSync('powershell.exe', ['-NoProfile', '-EncodedCommand', Buffer.from(ps, 'utf16le').toString('base64')], { windowsHide: true });
}

(async () => {
  if (await ping()) return openBrowser();

  const dir = dataDir();
  fs.mkdirSync(dir, { recursive: true });
  const logFile = path.join(dir, 'server.log');
  const out = fs.openSync(logFile, 'w');
  const child = spawn(process.execPath, [path.join(__dirname, 'server.js')], {
    cwd: __dirname,
    detached: true,
    windowsHide: true,
    stdio: ['ignore', out, out],
  });
  let exited = false;
  child.on('exit', () => (exited = true));
  child.unref();

  for (let i = 0; i < 40 && !exited; i++) {
    await new Promise((r) => setTimeout(r, 250));
    if (await ping()) return openBrowser();
  }
  const log = fs.existsSync(logFile) ? fs.readFileSync(logFile, 'utf8').trim().split('\n').slice(-4).join('\n') : '';
  showError(`風評モニターを起動できませんでした。\n\n${log}\n\n記録: ${logFile}`);
  process.exitCode = 1;
})();

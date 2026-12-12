'use strict';
// Windows 配布用 ZIP を作る(Node.js 本体を同梱し、インストールなしで動かせるようにする)
//   node scripts/build-release.js [Node.jsの版 例: v26.15.0]
// 出力: dist/fuhyo-monitor-windows-<版>.zip
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const crypto = require('crypto');

const ROOT = path.join(__dirname, '..');
const APP_VERSION = require('../package.json').version;
const TOP = '風評モニター';
// 配布に含めるもの(テストや開発用スクリプトは含めない)
const INCLUDE = [
  'はじめに実行.bat', '起動.bat', 'デモ表示.bat', '黒い画面で起動（不具合の調査用）.bat',
  'server.js', 'collect.js', 'launcher.js', 'setup.js', 'package.json', 'app.ico', 'README.md',
  'config/institutions.json', 'config/keywords.json', 'config/settings.example.json',
  'lib', 'public',
];

async function get(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  return Buffer.from(await res.arrayBuffer());
}

async function latestLts() {
  const index = JSON.parse((await get('https://nodejs.org/dist/index.json')).toString());
  return index.find((r) => r.lts && r.files.includes('win-x64-zip')).version;
}

// ZIP から指定のファイルを取り出す(中央ディレクトリを読む)
function extractFromZip(zip, wanted) {
  const eocd = zip.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  let p = zip.readUInt32LE(eocd + 16);
  const count = zip.readUInt16LE(eocd + 10);
  const out = {};
  for (let i = 0; i < count; i++) {
    const method = zip.readUInt16LE(p + 10);
    const csize = zip.readUInt32LE(p + 20);
    const nlen = zip.readUInt16LE(p + 28);
    const xlen = zip.readUInt16LE(p + 30);
    const clen = zip.readUInt16LE(p + 32);
    const local = zip.readUInt32LE(p + 42);
    const name = zip.toString('utf8', p + 46, p + 46 + nlen);
    const key = wanted.find((w) => name.endsWith(`/${w}`) && name.split('/').length === 2);
    if (key) {
      const start = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
      const data = zip.subarray(start, start + csize);
      out[key] = method === 8 ? zlib.inflateRawSync(data) : Buffer.from(data);
    }
    p += 46 + nlen + xlen + clen;
  }
  return out;
}

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

// ファイル名を UTF-8 と明示した ZIP を作る(Windows のエクスプローラーで日本語名が化けないように)
function writeZip(entries) {
  const locals = [];
  const centrals = [];
  let offset = 0;
  const now = new Date();
  const dosTime = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
  const dosDate = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
  for (const { name, data } of entries) {
    const nameBuf = Buffer.from(name, 'utf8');
    const comp = zlib.deflateRawSync(data, { level: 9 });
    const crc = crc32(data);
    const h = Buffer.alloc(30);
    h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt16LE(0x0800, 6); h.writeUInt16LE(8, 8);
    h.writeUInt16LE(dosTime, 10); h.writeUInt16LE(dosDate, 12); h.writeUInt32LE(crc, 14);
    h.writeUInt32LE(comp.length, 18); h.writeUInt32LE(data.length, 22); h.writeUInt16LE(nameBuf.length, 26);
    locals.push(h, nameBuf, comp);
    const c = Buffer.alloc(46);
    c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6); c.writeUInt16LE(0x0800, 8);
    c.writeUInt16LE(8, 10); c.writeUInt16LE(dosTime, 12); c.writeUInt16LE(dosDate, 14); c.writeUInt32LE(crc, 16);
    c.writeUInt32LE(comp.length, 20); c.writeUInt32LE(data.length, 24); c.writeUInt16LE(nameBuf.length, 28);
    c.writeUInt32LE(offset, 42);
    centrals.push(c, nameBuf);
    offset += 30 + nameBuf.length + comp.length;
  }
  const cdSize = centrals.reduce((n, b) => n + b.length, 0);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(cdSize, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, ...centrals, end]);
}

function listFiles(rel) {
  const abs = path.join(ROOT, rel);
  if (fs.statSync(abs).isFile()) return [rel];
  return fs.readdirSync(abs).flatMap((n) => listFiles(path.posix.join(rel, n)));
}

const GUIDE = `風評モニター 版${APP_VERSION}
九州財務局管内（熊本・大分・宮崎・鹿児島）の信用金庫・信用組合の報道とSNS・口コミを集め、風評につながりそうな動きを早めに見つけるための道具です。

■ はじめて使うとき（一度だけ）
1. このフォルダを、デスクトップやドキュメントなど消さない場所に置きます。
   （「ダウンロード」フォルダのままだと、整理したときに消してしまうことがあります）
2. 「はじめに実行.bat」をダブルクリックします。
   「WindowsによってPCが保護されました」と出たら、「詳細情報」→「実行」を選びます。
3. デスクトップに「風評モニター」のアイコンができ、ブラウザで画面が開きます。

■ ふだん使うとき
・デスクトップの「風評モニター」をダブルクリックします。ブラウザで画面が開きます。
・すでに起動しているときは、画面を開き直すだけです。何度押しても大丈夫です。
・起動している間は、3時間ごとに自動でニュースを集めます。
・やめるときは、画面右上の「終了」を押します。

■ 新しい版に入れ替えるとき
・古いフォルダを削除し、新しいフォルダを同じ場所に置いて「はじめに実行.bat」をもう一度実行します。
・集めた記事と設定は別の場所（%LOCALAPPDATA%\\FuhyoMonitor）に保存されているので、そのまま引き継がれます。

■ うまく動かないとき
・「黒い画面で起動（不具合の調査用）.bat」で起動すると、収集の様子が黒い画面に表示されます。
・記録は %LOCALAPPDATA%\\FuhyoMonitor\\server.log にあります。

■ 注意
・リスクの判定はキーワードによる自動判定です。必ず記事の原文を確認してください。
・このフォルダの runtime には、Node.js（${'{NODE}'}、MITライセンス）を同梱しています。
`;

(async () => {
  const nodeVersion = process.argv[2] || (await latestLts());
  const base = `https://nodejs.org/dist/${nodeVersion}`;
  const zipName = `node-${nodeVersion}-win-x64.zip`;
  console.log(`Node.js ${nodeVersion} を取得しています…`);
  const [nodeZip, sums] = await Promise.all([get(`${base}/${zipName}`), get(`${base}/SHASUMS256.txt`)]);
  const expected = sums.toString().split('\n').find((l) => l.endsWith(`  ${zipName}`))?.split(' ')[0];
  const actual = crypto.createHash('sha256').update(nodeZip).digest('hex');
  if (!expected || expected !== actual) throw new Error(`SHA256 が一致しません (${zipName})`);
  const { 'node.exe': nodeExe, LICENSE: license } = extractFromZip(nodeZip, ['node.exe', 'LICENSE']);
  if (!nodeExe || !license) throw new Error('node.exe または LICENSE が見つかりません');

  const entries = INCLUDE.flatMap(listFiles).map((rel) => ({ name: `${TOP}/${rel}`, data: fs.readFileSync(path.join(ROOT, rel)) }));
  entries.push({ name: `${TOP}/runtime/node.exe`, data: nodeExe });
  entries.push({ name: `${TOP}/runtime/LICENSE.txt`, data: license });
  const guide = GUIDE.replace('{NODE}', nodeVersion).replace(/\n/g, '\r\n');
  entries.push({ name: `${TOP}/使い方.txt`, data: Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(guide, 'utf8')]) });

  fs.mkdirSync(path.join(ROOT, 'dist'), { recursive: true });
  const out = path.join(ROOT, 'dist', `fuhyo-monitor-windows-${APP_VERSION}.zip`);
  fs.writeFileSync(out, writeZip(entries));
  console.log(`作成しました: ${out} (${(fs.statSync(out).size / 1e6).toFixed(1)} MB, Node.js ${nodeVersion})`);
})().catch((e) => {
  console.error(e.message);
  process.exit(1);
});

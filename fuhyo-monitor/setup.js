'use strict';
// 最初に一度だけ実行: デスクトップに「風評モニター」のアイコンを作り、起動する
const path = require('path');
const { spawnSync, spawn } = require('child_process');

if (process.platform !== 'win32') {
  console.log('アイコンの作成は Windows のみ対応です。npm start で起動してください。');
  process.exit(0);
}

const root = __dirname;
const q = (s) => `'${String(s).replace(/'/g, "''")}'`;
const ps = [
  '$desktop = [Environment]::GetFolderPath("Desktop")',
  '$link = Join-Path $desktop "風評モニター.lnk"',
  '$s = (New-Object -ComObject WScript.Shell).CreateShortcut($link)',
  `$s.TargetPath = ${q(process.execPath)}`,
  `$s.Arguments = '"' + ${q(path.join(root, 'launcher.js'))} + '"'`,
  `$s.WorkingDirectory = ${q(root)}`,
  `$s.IconLocation = ${q(path.join(root, 'app.ico'))} + ",0"`,
  '$s.WindowStyle = 7',
  '$s.Description = "九州財務局管内の信金・信組の風評モニター"',
  '$s.Save()',
  'Write-Output $link',
].join('; ');

const r = spawnSync('powershell.exe', ['-NoProfile', '-EncodedCommand', Buffer.from(ps, 'utf16le').toString('base64')], {
  encoding: 'utf8',
  windowsHide: true,
});
if (r.status !== 0) {
  console.error('デスクトップのアイコンを作れませんでした。');
  console.error(r.stderr || r.error?.message || '');
  console.error('代わりに、このフォルダの「起動.bat」をダブルクリックして使えます。');
  process.exit(1);
}
console.log(`デスクトップにアイコンを作りました: ${r.stdout.trim()}`);
console.log('これからは、デスクトップの「風評モニター」をダブルクリックして起動してください。');
console.log('いまから起動します…');
spawn(process.execPath, [path.join(root, 'launcher.js')], { cwd: root, detached: true, stdio: 'ignore', windowsHide: true }).unref();

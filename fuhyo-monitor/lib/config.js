'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const CONFIG_DIR = path.join(ROOT, 'config');

// 集めた記事と設定の置き場所。プログラムのフォルダの外に置き、新しい版に入れ替えても残るようにする。
// Windows: %LOCALAPPDATA%\FuhyoMonitor  それ以外: ~/.fuhyo-monitor  (FUHYO_DATA_DIR で変更可)
function dataDir() {
  if (process.env.FUHYO_DATA_DIR) return process.env.FUHYO_DATA_DIR;
  if (process.platform === 'win32' && process.env.LOCALAPPDATA) return path.join(process.env.LOCALAPPDATA, 'FuhyoMonitor');
  return path.join(require('os').homedir(), '.fuhyo-monitor');
}

// 以前の版はプログラムのフォルダ内 data/store.json に保存していたので、初回だけ移す
function storeFile() {
  const dir = dataDir();
  const file = path.join(dir, 'store.json');
  const legacy = path.join(ROOT, 'data', 'store.json');
  if (!fs.existsSync(file) && fs.existsSync(legacy)) {
    fs.mkdirSync(dir, { recursive: true });
    fs.copyFileSync(legacy, file);
    console.log(`[データ] 以前の記事を ${file} に移しました`);
  }
  return file;
}

const DEFAULT_SETTINGS = {
  port: 8787,
  collectIntervalHours: 3,
  newsLookbackDays: 7,
  spike: { recentDays: 3, baselineDays: 28, minCount: 3, ratio: 3 },
  notify: { minLevel: 'high', notifySpikes: true, email: { enabled: false } },
};

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function loadInstitutions() {
  return readJson(path.join(CONFIG_DIR, 'institutions.json')).institutions;
}

function loadKeywords() {
  return readJson(path.join(CONFIG_DIR, 'keywords.json'));
}

function loadSettings() {
  // データの置き場所の settings.json を優先し、なければプログラムのフォルダの config/settings.json を使う
  const file = [path.join(dataDir(), 'settings.json'), path.join(CONFIG_DIR, 'settings.json')].find((f) => fs.existsSync(f));
  const user = file ? readJson(file) : {};
  return {
    ...DEFAULT_SETTINGS,
    ...user,
    spike: { ...DEFAULT_SETTINGS.spike, ...(user.spike || {}) },
    notify: { ...DEFAULT_SETTINGS.notify, ...(user.notify || {}) },
  };
}

module.exports = { ROOT, dataDir, storeFile, loadInstitutions, loadKeywords, loadSettings };

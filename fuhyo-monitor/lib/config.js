'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const CONFIG_DIR = path.join(ROOT, 'config');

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
  const file = path.join(CONFIG_DIR, 'settings.json');
  const user = fs.existsSync(file) ? readJson(file) : {};
  return {
    ...DEFAULT_SETTINGS,
    ...user,
    spike: { ...DEFAULT_SETTINGS.spike, ...(user.spike || {}) },
    notify: { ...DEFAULT_SETTINGS.notify, ...(user.notify || {}) },
  };
}

module.exports = { ROOT, loadInstitutions, loadKeywords, loadSettings };

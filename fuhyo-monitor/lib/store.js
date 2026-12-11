'use strict';
// JSONファイルによる保存(data/store.json)
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

function emptyStore() {
  return { items: [], alerts: [], lastCollect: null, lastErrors: [], notifiedSpikes: {} };
}

class Store {
  constructor(file) {
    this.file = file;
    this.data = fs.existsSync(file) ? { ...emptyStore(), ...JSON.parse(fs.readFileSync(file, 'utf8')) } : emptyStore();
  }

  save() {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const tmp = `${this.file}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.data, null, 1));
    fs.renameSync(tmp, this.file);
  }

  static itemId(institutionId, title, link) {
    const key = `${institutionId}|${String(title).replace(/\s+/g, '')}|${title ? '' : link}`;
    return crypto.createHash('sha1').update(key).digest('hex').slice(0, 16);
  }

  // 新規なら追加してtrueを返す
  add(item) {
    if (this.data.items.some((it) => it.id === item.id)) return false;
    this.data.items.push(item);
    return true;
  }

  addAlert(alert) {
    this.data.alerts.unshift({ id: crypto.randomUUID(), createdAt: new Date().toISOString(), ...alert });
    this.data.alerts = this.data.alerts.slice(0, 500);
  }
}

module.exports = { Store };

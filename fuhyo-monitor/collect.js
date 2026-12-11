'use strict';
// 1回だけ収集して終了する(タスクスケジューラやcronから呼ぶ用)
const path = require('path');
const { ROOT, loadInstitutions, loadKeywords, loadSettings } = require('./lib/config');
const { buildDictionary } = require('./lib/score');
const { Store } = require('./lib/store');
const { collectNews } = require('./lib/collect');
const { buildAlerts, sendEmail } = require('./lib/notify');

(async () => {
  const settings = loadSettings();
  const institutions = loadInstitutions();
  const store = new Store(path.join(ROOT, 'data', 'store.json'));
  const { added, errors } = await collectNews({ institutions, dict: buildDictionary(loadKeywords()), store, settings });
  const alerts = buildAlerts({ newItems: added, institutions, store, settings });
  store.save();
  await sendEmail(alerts, settings);
  console.log(`新規 ${added.length}件 / アラート ${alerts.length}件`);
  for (const e of errors) console.error(`  取得失敗: ${e.name}: ${e.message}`);
})();

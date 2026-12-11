'use strict';
// アラートの記録とメール通知(nodemailerがあり、設定が有効な場合のみ送信)
const { LEVEL_RANK, detectSpike } = require('./stats');

const LEVEL_JA = { high: '高', medium: '中', low: '低', none: 'なし' };

function buildAlerts({ newItems, institutions, store, settings, now = Date.now() }) {
  const alerts = [];
  const min = LEVEL_RANK[settings.notify.minLevel] ?? LEVEL_RANK.high;
  const nameOf = Object.fromEntries(institutions.map((i) => [i.id, i.name]));
  for (const it of newItems) {
    if (LEVEL_RANK[it.level] >= min) {
      alerts.push({
        kind: 'item',
        level: it.level,
        institutionId: it.institutionId,
        itemId: it.id,
        message: `【${LEVEL_JA[it.level]}】${nameOf[it.institutionId]}: ${it.title}`,
        url: it.url,
      });
    }
  }
  if (settings.notify.notifySpikes) {
    const today = new Date(now).toISOString().slice(0, 10);
    for (const inst of institutions) {
      const sp = detectSpike(store.data.items.filter((it) => it.institutionId === inst.id), settings.spike, now);
      // 同じ機関の急増は1日1回まで通知
      if (sp.isSpike && store.data.notifiedSpikes[inst.id] !== today) {
        store.data.notifiedSpikes[inst.id] = today;
        alerts.push({
          kind: 'spike',
          level: 'medium',
          institutionId: inst.id,
          message: `【急増】${inst.name}: 直近${settings.spike.recentDays}日のリスク該当 ${sp.recent}件(平常時の目安 ${sp.expected}件)`,
        });
      }
    }
  }
  for (const a of alerts) store.addAlert(a);
  return alerts;
}

async function sendEmail(alerts, settings, log = console) {
  const email = settings.notify.email || {};
  if (!alerts.length || !email.enabled) return { sent: false, reason: email.enabled ? 'no-alerts' : 'disabled' };
  let nodemailer;
  try {
    nodemailer = require('nodemailer');
  } catch {
    log.warn('[通知] nodemailer が未インストールのためメールを送れません。npm install を実行してください。');
    return { sent: false, reason: 'no-nodemailer' };
  }
  const t = nodemailer.createTransport({
    host: email.smtp.host,
    port: email.smtp.port,
    secure: !!email.smtp.secure,
    auth: email.smtp.user ? { user: email.smtp.user, pass: email.smtp.pass } : undefined,
  });
  const body = alerts.map((a) => `${a.message}${a.url ? `\n  ${a.url}` : ''}`).join('\n\n');
  await t.sendMail({
    from: email.from,
    to: email.to,
    subject: `[風評モニター] アラート ${alerts.length}件`,
    text: `${body}\n\n※ キーワードによる自動判定です。内容は原文で確認してください。`,
  });
  return { sent: true };
}

module.exports = { buildAlerts, sendEmail, LEVEL_JA };

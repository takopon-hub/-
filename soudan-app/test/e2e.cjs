// 画面の通し確認(Playwright)。開発用サーバー(vite と dev/api-shim.mjs)と、
// 空の開発用DB(パスコード operator-demo-1 / viewer-demo-22)が起動している状態で実行する。
//   BASE=http://localhost:5173 SHOTS=/path/to/dir DATABASE_URL=postgres://.../soudan_dev node test/e2e.cjs
// DATABASE_URL を渡すと、20分超の強調表示と全削除の結果をDBで確かめる(開発用DB専用。_dev で終わること)。
const { chromium, devices } = require('playwright');
const assert = require('node:assert/strict');

const BASE = process.env.BASE ?? 'http://localhost:5173';
const SHOTS = process.env.SHOTS;
const DBURL = process.env.DATABASE_URL;
if (DBURL && !/_dev(\?.*)?$/.test(DBURL)) throw new Error('DATABASE_URL は開発用DB(名前が _dev で終わる)にしてください');
const OP = 'operator-demo-1';
const VW = 'viewer-demo-22';
const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true }); };

async function login(page, pass) {
  await page.goto(BASE);
  await page.fill('#pass', pass);
  await page.click('button:has-text("ログイン")');
}

(async () => {
  const pg = DBURL ? new (require('pg').Client)({ connectionString: DBURL }) : null;
  if (pg) await pg.connect();
  const browser = await chromium.launch();
  const phone = { ...devices['iPhone 13'], locale: 'ja-JP' };
  const opCtx = await browser.newContext(phone);
  const vwCtx = await browser.newContext(phone);
  const op = await opCtx.newPage();
  const vw = await vwCtx.newPage();
  const errors = [];
  for (const p of [op, vw]) p.on('pageerror', (e) => errors.push(e.message));
  op.on('dialog', (d) => d.accept());

  // --- ログイン
  await login(vw, 'wrong-pass-123');
  await vw.waitForSelector('text=パスコードが違います');
  await vw.fill('#pass', VW);
  await vw.click('button:has-text("ログイン")');
  // 相談ブース(相談先の職員)は、最初に自分のブースを選ぶ。選ぶまではタブも出ない
  await vw.waitForSelector('h2:has-text("自分のブースを選んでください")');
  assert.equal(await vw.locator('[data-booth]').count(), 17);
  assert.equal(await vw.locator('nav.tabs').count(), 0);
  await shot(vw, '02-booth-choose');
  await vw.click('[data-booth="肥後銀行"]');
  await vw.click('[data-confirm-ok]');
  await vw.waitForSelector('h2.page-title:has-text("肥後銀行")');
  assert.deepEqual(await vw.locator('nav.tabs a').allInnerTexts(), ['相談', '集計'], '相談ブースのタブの並び');
  await login(op, OP);
  await op.waitForSelector('text=操作者');

  // --- 受付: 最初の相談先・希望先だけ。氏名・電話・メモの入力欄はない(番号管理)
  async function register(firstDesk, wishDesks = []) {
    await op.click('nav.tabs a:has-text("受付")');
    const next = op.locator('button:has-text("次の方を受付する")');
    if (await next.count()) await next.click();
    assert.equal(await op.locator('#phone').count(), 0, '電話番号の入力欄がない');
    assert.equal(await op.locator('#surname').count(), 0, '氏名の入力欄がない');
    assert.equal(await op.locator('#memo').count(), 0, 'メモ欄もない');
    await op.click(`label.radio:has-text("${firstDesk}")`);
    for (const w of wishDesks) await op.click(`button.chip:text-is("${w}")`);
    assert.equal(await op.locator('.check').count(), 0, '同意チェックはない');
    await op.click('button:has-text("受付する")');
    await op.waitForSelector('.big-no');
    return (await op.locator('.big-no').innerText()).trim();
  }
  const n1 = await register('肥後銀行', ['熊本銀行', '熊本弁護士会①']);
  assert.equal(n1, '001');
  for (let i = 0; i < 4; i++) await register('肥後銀行');
  await register('熊本弁護士会①');
  await op.click('nav.tabs a:has-text("受付")');
  await op.click('button:has-text("次の方を受付する")');
  await shot(op, '01-register-form');

  // --- ボード: 区分の順序と色分け、待ち人数の段階色
  await op.click('nav.tabs a:has-text("ボード")');
  await op.waitForSelector('h2.group-title');
  const groups = await op.locator('h2.group-title').allInnerTexts();
  assert.deepEqual(groups, ['公的機関等', '民間協会', '金融機関']);
  const names = await op.locator('article.desk h3').allInnerTexts();
  assert.deepEqual(names.slice(0, 6), ['熊本弁護士会①', '熊本弁護士会②', '九州財務局', '建築士事務所協会①', '建築士事務所協会②', '賃貸住宅経営者協会']);
  const cls = (n) => op.locator(`article.desk:has(h3:text-is("${n}"))`).getAttribute('class');
  assert.match(await cls('熊本弁護士会①'), /\blv1\b/, '1人待ちは薄黄');
  assert.match(await cls('熊本弁護士会②'), /\blv0\b/, '待ちなしは色なし');
  assert.match(await cls('肥後銀行'), /\blv5\b/, '5人待ちは赤');
  assert.match(await cls('熊本弁護士会①'), /cat-public/);
  assert.match(await cls('賃貸住宅経営者協会'), /cat-private/);
  assert.match(await cls('肥後銀行'), /cat-finance/);
  await vw.waitForSelector('h3:has-text("待っている方 (5人)")', { timeout: 8000 });
  // 他の画面のURLを直接開いても、自分のブースの画面のまま(ほかの相談先は見えない)
  for (const h of ['', 'desk/1', 'visitors', 'summary', 'admin', 'register']) {
    await vw.goto(`${BASE}/#/${h}`);
    await vw.waitForSelector('h2.page-title:has-text("肥後銀行")');
    assert.ok(!/弁護士会|熊本銀行|006番/.test(await vw.locator('body').innerText()), `#/${h} で他の相談先が見えない`);
  }
  await vw.goto(`${BASE}/#/`);
  assert.match(await vw.locator('.booth-now').innerText(), /—\s*相談の経過\(分\)\s*5\s*待っている人\s*0\s*相談済み/);
  assert.match(await vw.locator('.role').innerText(), /相談ブース/);
  assert.ok(!/閲覧/.test(await vw.locator('body').innerText()), '「閲覧」の文字が残っていない');
  await shot(vw, '02c-booth-waiting');

  // --- ボード先頭の注意表示: 空いているブースに待ちがいる相談先が並ぶ
  await op.waitForSelector('.guide-box');
  assert.match(await op.locator('.guide-box').innerText(), /肥後銀行 が空いています/);
  assert.match(await cls('肥後銀行'), /\bready\b/);
  await shot(op, '02b-board-guide');

  assert.match(await cls('熊本弁護士会①'), /lv1/);
  assert.equal(await op.locator('article.desk:has(h3:text-is("熊本弁護士会①")) .count b.nz').count(), 1, '待ちありの数字は色付き');
  assert.equal(await op.locator('article.desk:has(h3:text-is("熊本弁護士会②")) .count b.nz').count(), 0, '0人は色なし');
  const tops = await op.evaluate(() => [document.querySelector('.summary').getBoundingClientRect().top, document.querySelector('article.desk').getBoundingClientRect().top]);
  assert.ok(tops[0] > tops[1], '受付累計などの数表示はボードの下にある');

  // --- 相談先画面: 先頭の山田が不在 → 次の佐藤と入れ替え
  await op.click('article.desk:has(h3:text-is("肥後銀行")) h3');
  await op.waitForSelector('ol.numbered li');
  const order = () => op.locator('ol.numbered li .name').evaluateAll((els) => els.map((e) => e.childNodes[0].textContent.trim()));
  assert.deepEqual((await order()).slice(0, 3), ['001番', '002番', '003番']);
  await op.locator('ol.numbered li').first().locator('button:has-text("不在 → 次の人と入替")').click();
  await op.waitForFunction(() => document.querySelector('ol.numbered li .name')?.textContent?.startsWith('002'));
  assert.deepEqual((await order()).slice(0, 3), ['002番', '001番', '003番']);
  await shot(op, '03-desk-swapped');

  // --- 付け替え: 鈴木(3番目)を熊本信用金庫の最後尾へ
  await op.locator('ol.numbered li', { hasText: '003番' }).locator('button:has-text("別の相談先へ付け替え")').click();
  await op.waitForSelector('[role=dialog]');
  await shot(op, '04-move-sheet');
  await op.click('[role=dialog] button.row-btn:has-text("熊本信用金庫")');
  await op.waitForSelector('[data-confirm-ok]');
  await op.click('[data-confirm-ok]');
  await op.waitForFunction(() => ![...document.querySelectorAll('ol.numbered li .name')].some((e) => e.textContent.includes('003')));

  // --- 佐藤を開始 → 20分超の強調(DBで開始時刻を25分前にずらす)
  await op.locator('ol.numbered li').first().locator('button:has-text("案内して開始")').click();
  await op.waitForSelector('[data-confirm-ok]');
  assert.match(await op.locator('[role=dialog]:has([data-confirm-ok])').innerText(), /案内先[\s\S]*肥後銀行/);
  await op.click('[data-confirm-ok]');
  await op.waitForSelector('.elapsed');
  assert.equal(await op.locator('.elapsed.over').count(), 0, '開始直後は強調しない');
  if (pg) {
    await pg.query(`update app.ticket set started_at = now() - interval '25 minutes' where status = 'serving'`);
    await op.waitForSelector('.elapsed.over', { timeout: 8000 });
    await vw.waitForSelector('.booth-now .over', { timeout: 8000 });
    await shot(vw, '05c-booth-overtime');
    assert.match(await op.locator('.elapsed.over').first().innerText(), /2[0-9]\s*分経過/);
    await shot(op, '05-desk-overtime');
  }

  // --- 終了 → 相談内容の記録(分類を複数選び、短い補足)→ 次の行き先: 佐藤は希望なし → 弁護士会①へ
  await op.click('button:has-text("終了")');
  await op.waitForSelector('[role=dialog]:has-text("相談内容の記録")');
  assert.match(await op.locator('[role=dialog]').innerText(), /個人が特定できる内容は書かないでください/, '自由記述に注意書き');
  assert.equal(await op.locator('#consult-note').getAttribute('maxlength'), '100');
  await op.click('[role=dialog] button[data-topic="住宅ローン(新規借入)"]');
  await op.click('[role=dialog] button[data-topic="公的支援・補助金"]');
  await op.fill('#consult-note', '返済期間の延長を希望');
  await shot(op, '05a-consult-sheet');
  await op.click('[role=dialog] button:has-text("記録する")');
  await op.waitForSelector('[role=dialog] h2:has-text("次の行き先")');
  assert.equal(await op.locator('[role=dialog] h3:has-text("受付時に希望していた")').count(), 0);
  await op.click('[role=dialog] button.row-btn:has-text("熊本弁護士会①")');
  await op.waitForSelector('[data-confirm-ok]');
  await op.click('[data-confirm-ok]');

  // --- 一連の流れ: 行き先を決めたあと、続けて次の人(山田)の案内シートが出る → そこから開始
  await op.waitForSelector('[role=dialog]:has-text("続けて、次の方をご案内")');
  assert.match(await op.locator('[role=dialog]').innerText(), /001番/);
  await shot(op, '05b-guide-sheet');
  await op.click('[role=dialog] button:has-text("案内して開始")');
  await op.waitForSelector('[data-confirm-ok]');
  await op.click('[data-confirm-ok]');
  await op.waitForSelector('ul.list li:has-text("001番")');
  await op.click('button:has-text("終了")');
  await op.waitForSelector('[role=dialog]:has-text("相談内容の記録")');
  await op.click('[role=dialog] button:has-text("記録せず次へ")');            // 記録はあとで相談先の職員が行う
  await op.waitForSelector('[role=dialog] h3:has-text("受付時に希望していた")');
  const wished = await op.locator('[role=dialog] ul.list').first().locator('li strong').allInnerTexts();
  assert.deepEqual(wished.sort(), ['熊本弁護士会①', '熊本銀行'].sort());
  assert.equal(await op.locator('[role=dialog] .badge:has-text("希望")').count(), 2);
  await shot(op, '06-next-sheet');
  await op.click('[role=dialog] button.row-btn:has-text("熊本銀行")');
  await op.waitForSelector('[data-confirm-ok]');
  assert.match(await op.locator('[role=dialog]:has([data-confirm-ok])').innerText(), /行き先[\s\S]*熊本銀行/); await shot(op, '06b-confirm');
  await op.click('[data-confirm-ok]');
  await op.click('[role=dialog] button:has-text("あとで")');

  // --- 相談ブース(相談先の職員): 自分のブースの相談メモを書く → 次の方を受付 → 終了 → メモ
  const doneLi = (no) => vw.locator('ul[aria-label="相談が終わった方"] li', { hasText: no });
  await doneLi('001番').locator('button:has-text("メモを書く")').click();
  await vw.waitForSelector('[role=dialog]:has-text("相談内容の記録")');
  await vw.click('[role=dialog] button[data-topic="二重ローン・被災ローン減免制度"]');
  await vw.click('[role=dialog] button[data-topic="住宅ローン(新規借入)"]');
  await vw.click('[role=dialog] button:has-text("記録する")');
  await vw.waitForSelector('ul[aria-label="相談が終わった方"] li:has-text("001番"):has-text("二重ローン")');
  const waitLi = (no) => vw.locator('ol[aria-label="待っている方"] li', { hasText: no });
  await waitLi('004番').locator('button:has-text("受付")').click();
  await vw.click('[data-confirm-cancel]');
  assert.equal(await vw.locator('ul[aria-label="相談中"] li').count(), 0, 'やめるを押すと受付されない');
  await waitLi('004番').locator('button:has-text("受付")').click();
  await vw.click('[data-confirm-ok]');
  await vw.waitForSelector('ul[aria-label="相談中"] li:has-text("004番")');
  assert.equal(await waitLi('005番').locator('button:has-text("受付")').isDisabled(), true, '相談中は次の方を受付できない');
  await shot(vw, '07-booth-serving');
  await op.waitForSelector('ul.list li:has-text("004番") .elapsed', { timeout: 8000 });   // 操作者の画面にも反映
  await vw.click('ul[aria-label="相談中"] button:has-text("終了")');
  await vw.click('[data-confirm-ok]');
  await vw.waitForSelector('[role=dialog]:has-text("相談内容の記録")');
  await vw.click('[role=dialog] button[data-topic="返済・条件変更"]');
  await vw.click('[role=dialog] button:has-text("記録する")');
  await vw.waitForSelector('ul[aria-label="相談が終わった方"] li:has-text("004番"):has-text("返済・条件変更")');
  await op.click('nav.tabs a:has-text("ボード")');
  await op.waitForSelector('.warn-link:has-text("行き先未決定")', { timeout: 8000 });     // 次の行き先は操作者が決める
  await shot(vw, '07a-booth-done');

  // --- 相談ブースの集計: 自分のブースの人数・時間・内容だけ
  await vw.click('nav.tabs a:has-text("集計")');
  await vw.waitForSelector('table[aria-label="相談の内容別の件数"]');
  assert.match(await vw.locator('section[aria-label="人数"]').innerText(), /3\s*受付した人\s*3\s*相談を終えた人\s*0\s*メモ未記入/);
  assert.match(await vw.locator('section[aria-label="相談時間"]').innerText(), /2[5-9]\s*最長/);
  assert.match(await vw.locator('table[aria-label="相談の内容別の件数"] tbody tr').first().innerText(), /住宅ローン\(新規借入\)\s+2\s+67%/);
  assert.ok(!/弁護士会|熊本銀行/.test(await vw.locator('body').innerText()), '集計に他の相談先が出ない');
  assert.equal(await vw.locator('button:has-text("CSV"), button:has-text("明細")').count(), 0);
  await shot(vw, '07d-booth-summary');

  // --- ブースの選び直し: 別のブースにすると、前のブースの人は見えない。再読み込みしても選んだまま
  await vw.click('button:has-text("ブースを変える")');
  await vw.click('[data-confirm-ok]');
  await vw.click('[data-booth="熊本信用金庫"]');
  await vw.click('[data-confirm-ok]');
  await vw.waitForSelector('ol[aria-label="待っている方"] li:has-text("003番")');
  assert.ok(!/001番|002番|肥後銀行/.test(await vw.locator('body').innerText()));
  await vw.reload();
  await vw.waitForSelector('h2.page-title:has-text("熊本信用金庫")');
  // 操作者は「管理」タブの中で 管理 / 集計 を切り替える
  assert.equal(await op.locator('nav.tabs a', { hasText: '集計' }).count(), 0, '操作者の下のタブに集計は単独で出ない');
  assert.deepEqual(await op.locator('nav.tabs a').allInnerTexts(), ['受付', 'ボード', '相談者', '管理'], 'タブの並び');
  await op.click('nav.tabs a:has-text("管理")');
  await op.click('nav.seg a:has-text("集計")');
  await op.waitForSelector('button:has-text("明細")');
  assert.match(await op.locator('nav.tabs a.on').innerText(), /管理/, '集計を開いても管理タブが選択状態');
  const [dl] = await Promise.all([op.waitForEvent('download'), op.click('button:has-text("明細")')]);
  const csv = require('node:fs').readFileSync(await dl.path(), 'utf8');
  assert.ok(csv.startsWith('\ufeff受付番号,相談先'), 'BOM 付き CSV(Excel で文字化けしない)');
  assert.match(csv, /002,肥後銀行,金融機関,相談済み,.*住宅ローン\(新規借入\)、公的支援・補助金,1,0,0,1,.*返済期間の延長を希望/);
  await shot(op, '07e-summary-operator');

  // --- 離席: 相談者画面から、説明・了承つきで待ち行列から外れる → 戻ると最後尾
  await op.click('nav.tabs a:has-text("相談者")');
  await op.click('a.row-btn:has-text("005番")');
  await op.click('button:has-text("昼食などで離席")');
  await op.waitForSelector('[role=dialog]:has-text("先にご案内することがあります")');
  await shot(op, '07b-away-sheet');
  await op.click('[role=dialog] button:has-text("離席にする")');
  await op.waitForSelector('.badge:has-text("離席中")');
  await op.click('button:has-text("戻った")');
  await op.waitForSelector('.badge:has-text("待機中")');

  // --- 確認画面で「やめる」を押すと登録されない
  await op.click('nav.tabs a:has-text("相談者")');
  await op.click('a.row-btn:has-text("003番")');
  await op.click('button:text-is("帰宅")');
  await op.waitForSelector('[data-confirm-cancel]');
  await op.click('[data-confirm-cancel]');
  assert.equal(await op.locator('.badge:text-is("帰宅")').count(), 0, 'やめるを押すと帰宅にならない');

  // --- ボードの相談先カードに相談実績(完了件数と一覧)が出る
  await op.click('nav.tabs a:has-text("ボード")');
  await op.waitForSelector('article.desk:has(h3:text-is("肥後銀行")) .record');
  await op.click('article.desk:has(h3:text-is("肥後銀行")) .record summary');
  const rec = await op.locator('article.desk:has(h3:text-is("肥後銀行")) .record').innerText();
  assert.match(rec, /相談実績 3件/);
  assert.match(rec, /002番/);
  await shot(op, '06c-record');

  // --- 相談ブースも、画面上部のボタンで 自動 → ライト → ダーク と切り替えられる
  const vbg = () => vw.evaluate(() => getComputedStyle(document.body).backgroundColor);
  await vw.emulateMedia({ colorScheme: 'dark' });
  assert.equal(await vbg(), 'rgb(17, 22, 29)');
  await vw.click('button.theme-btn');
  await vw.waitForSelector('button.theme-btn:has-text("ライト")');
  assert.equal(await vbg(), 'rgb(244, 246, 249)', '相談ブースもライトにできる');
  await shot(vw, '07c-viewer-light');
  await vw.goto(`${BASE}/#/stats`);
  await vw.evaluate(() => document.documentElement.dataset.theme = 'dark');
  await shot(vw, '07f-booth-dark');
  await vw.evaluate(() => document.documentElement.dataset.theme = 'light');
  await vw.click('button.theme-btn');
  assert.equal(await vbg(), 'rgb(17, 22, 29)');
  await vw.click('button.theme-btn');
  await vw.waitForSelector('button.theme-btn:has-text("自動")');

  await vw.emulateMedia({ colorScheme: 'light' });

  // --- 通信断: オフラインで「帰宅」→ 保存され、復帰後に自動送信される
  await op.click('nav.tabs a:has-text("相談者")');
  await op.click('a.row-btn:has-text("004番")');
  await opCtx.setOffline(true);
  await op.click('button:text-is("帰宅")');
  await op.waitForSelector('[data-confirm-ok]');
  await op.click('[data-confirm-ok]');
  await op.waitForSelector('.banner.warn:has-text("未送信")');
  await op.waitForSelector('.banner.error:has-text("通信できません")', { timeout: 8000 });
  await shot(op, '08-offline');
  await opCtx.setOffline(false);
  await op.waitForSelector('.banner.warn', { state: 'detached', timeout: 12000 });
  await op.waitForSelector('.badge:text-is("帰宅")');

  // --- 全削除(Supabaseと同様に WHERE なしの全件削除をAPI経由で呼ぶ): 確認文字がないと押せない
  await op.click('nav.tabs a:has-text("管理")');
  await shot(op, '09-admin');
  const purge = op.locator('button:has-text("すべて削除する")');
  assert.equal(await purge.isDisabled(), true);
  await op.fill('#purge', '全データを削除');
  await purge.click();
  await op.waitForSelector('#pass');
  await vw.waitForSelector('#pass', { timeout: 8000 });
  if (pg) {
    for (const t of ['visitor', 'ticket', 'consult', 'op_log']) {
      assert.equal((await pg.query(`select count(*)::int n from app.${t}`)).rows[0].n, 0, `${t} が空になる`);
    }
  }

  assert.deepEqual(errors, [], 'ブラウザ上のエラーなし');
  await browser.close();
  if (pg) await pg.end();
  console.log('E2E OK');
})().catch((e) => { console.error(e); process.exit(1); });

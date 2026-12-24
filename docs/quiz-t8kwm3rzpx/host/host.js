/* 管理者画面。ゲームの進行と採点はすべてここで行い、参加者には表示用の内容だけを送る。
   正解は発表するまで参加者へ送らない。 */
Quiz.unlock('host').then(bank => {
  const { esc, qText, hex, same, START_SENIOR, START_JUNIOR } = Quiz;
  const $ = id => document.getElementById(id);
  const KEY = 'stella-quiz-host2';
  const newQ = (text = '', choices = ['', '', '', ''], answer = []) => ({ id: hex(4), text, choices, answer });
  const fresh = () => ({ game: hex(4), phase: 'lobby', i: 0, players: {}, removed: [], done: [] });
  let S;
  try { S = JSON.parse(localStorage.getItem(KEY)); localStorage.removeItem('stella-quiz-host'); } catch (e) { S = null; }
  if (!S?.code) S = { code: hex(24), rev: 0, ver: '', edited: false, questions: [], ...fresh() };
  let dead = false, net = null, online = false, saveErr = false, stageHtml = '';
  const joinUrl = new URL('../#' + S.code, location.href).href;
  const q = () => S.questions[S.i];
  const maxScore = () => START_JUNIOR + S.questions.length; // 半年未満の人が全問正解したときの点数
  const ready = x => x.text.trim() && x.choices.filter(c => c.trim()).length >= 2 && x.choices.every(c => c.trim()) && x.answer.length > 0;

  // 発表済みの問題だけで採点する。正解を直すと点数も自動で直る
  function standings() {
    const list = Object.entries(S.players).map(([id, p]) => {
      let score = p.senior ? START_SENIOR : START_JUNIOR, right = 0;
      S.done.forEach(qid => {
        const x = S.questions.find(v => v.id === qid);
        if (x && x.answer.length && same(p.ans[qid], x.answer)) { score++; right++; }
      });
      const cur = q() && p.ans[q().id];
      return { id, name: p.name, senior: p.senior, color: p.color, score, right, c: cur ?? null, ok: !!cur && same(cur, q().answer) };
    });
    // 点数順。同じ点なら同順位
    for (const p of list) p.rank = 1 + list.filter(o => o.score > p.score).length;
    return list;
  }

  function publish() {
    if (!net || dead) return;
    const x = q(), show = S.phase === 'question' || S.phase === 'reveal', open = S.phase === 'reveal';
    net.publish('s', {
      rev: S.rev, game: S.game, phase: S.phase, max: maxScore(), removed: S.removed,
      no: show ? S.i + 1 : 0, total: S.questions.length,
      q: show ? { id: x.id, text: x.text, choices: x.choices, multi: x.answer.length > 1 } : null,
      answer: open ? x.answer : null,
      players: standings().map(({ id, name, senior, color, score, right, rank, c, ok }) => ({ id, name, senior, color, score, right, rank, done: !!c, ...(open ? { c, ok } : {}) })),
      acks: Object.fromEntries(Object.entries(S.players).map(([id, p]) => [id, p.rev])),
    });
  }
  function commit() {
    if (dead) return;
    S.rev = Math.max(Date.now(), S.rev + 1);
    try { localStorage.setItem(KEY, JSON.stringify(S)); saveErr = false; } catch (e) { saveErr = true; }
    publish(); draw();
  }

  function receive(topic, m) {
    if (dead) return;
    const id = topic.slice(2);
    if (!/^[0-9a-f]{16}$/.test(id) || m.game !== S.game || S.removed.includes(id)) return;
    let p = S.players[id];
    if (p && m.rev <= p.rev) return;
    if (!p) {
      if (Object.keys(S.players).length >= 30 || typeof m.name !== 'string' || !m.name.trim()) return;
      const used = Object.values(S.players).map(o => o.color);
      let color = 0; while (used.includes(color)) color++;
      p = S.players[id] = { name: m.name.trim().slice(0, 12), senior: !!m.senior, color, ans: {} };
    }
    p.rev = m.rev;
    const x = q();
    const c = m.ans?.c;
    if (S.phase === 'question' && m.ans?.q === x.id && Array.isArray(c) && c.length && new Set(c).size === c.length && c.every(v => Number.isInteger(v) && v >= 0 && v < x.choices.length)) p.ans[x.id] = c;
    commit();
  }

  const drawRace = Quiz.race($('race'));
  function drawStage(list) {
    const x = q();
    let h;
    if (S.phase === 'lobby') {
      h = `<p class="no">参加者を待っています</p><p class="q">URLを開いて、ユーザー名を入れてください</p><div class="join"><input type="text" id="url" readonly aria-label="参加用URL" value="${esc(joinUrl)}"><button type="button" data-copy>コピー</button></div>`;
    } else if (S.phase === 'final') {
      h = `<p class="no">結果発表</p><p class="q">優勝は ${list.filter(p => p.rank === 1).map(p => esc(p.name) + 'さん').join('、')}！</p><ol class="podium">${[...list].sort((a, b) => a.rank - b.rank).map(p => `<li><b>${p.rank}位</b><span>${esc(p.name)}</span><span>正解${p.right}問</span><strong>${p.score}点</strong></li>`).join('')}</ol>`;
    } else {
      const open = S.phase === 'reveal';
      h = `<p class="no">第${S.i + 1}問（全${S.questions.length}問）</p><p class="q">${x.answer.length > 1 ? '<span class="many">複数回答あり<small>当てはまるものをすべて選んでください</small></span>' : ''}${qText(x.text)}</p><ul class="choices">` + x.choices.map((c, i) => {
        const n = list.filter(p => p.c?.includes(i)).length;
        const inner = `<b>${i + 1}</b><span>${esc(c)}</span>`;
        const r = x.answer.includes(i);
        return open ? `<li><div class="choice ${r ? 'right' : 'dim'}">${inner}<small>${r ? '正解 ' : ''}${n}人</small></div></li>` : `<li><div class="choice">${inner}</div></li>`;
      }).join('') + '</ul>';
    }
    if (h !== stageHtml) $('stage').innerHTML = stageHtml = h;
  }

  function draw() {
    if (dead) return;
    const list = standings(), x = q(), n = list.length, a = list.filter(p => p.c != null).length;
    drawStage(list); drawRace({ list: list.map(p => ({ ...p, done: !!p.c })), phase: S.phase, max: maxScore() });
    $('net').textContent = online ? '接続済み' : '接続中';
    $('net').classList.toggle('on', online);
    const bad = S.questions.findIndex(v => !ready(v)), lastQ = S.i >= S.questions.length - 1, b = $('next');
    $('undo').hidden = S.phase !== 'reveal';
    b.disabled = false;
    let msg;
    if (S.phase === 'lobby') {
      b.textContent = '第1問を出す';
      b.disabled = !n || bad >= 0 || !S.questions.length;
      msg = !S.questions.length ? '「問題と設定」で問題を追加してください' : bad >= 0 ? `第${bad + 1}問に空欄か、正解の選び忘れがあります。「問題と設定」で直してください` : n ? `${n}人が参加しています` : '参加者が入ると始められます';
    } else if (S.phase === 'question') {
      b.textContent = '正解を発表';
      msg = `${n}人中 ${a}人が回答済み`;
    } else if (S.phase === 'reveal') {
      b.textContent = lastQ ? '結果発表' : '次の問題へ';
      if (!lastQ && !ready(S.questions[S.i + 1])) { b.disabled = true; msg = `第${S.i + 2}問に空欄か、正解の選び忘れがあります`; } else msg = `${n}人中 ${list.filter(p => p.ok).length}人が正解`;
    } else { b.textContent = 'もう一度あそぶ'; msg = 'おつかれさまでした'; }
    $('msg').textContent = saveErr ? 'このブラウザに保存できません。画面を閉じないでください' : msg;
  }

  const reveal = () => { S.phase = 'reveal'; if (!S.done.includes(q().id)) S.done.push(q().id); commit(); };
  function restart() {
    for (const id of Object.keys(S.players)) net?.clear('p/' + id);
    Object.assign(S, fresh()); refill(); commit();
  }
  $('next').addEventListener('click', () => {
    if (S.phase === 'lobby') { S.phase = 'question'; S.i = 0; commit(); }
    else if (S.phase === 'question') reveal();
    else if (S.phase === 'reveal') { if (S.i >= S.questions.length - 1) S.phase = 'final'; else { S.i++; S.phase = 'question'; } commit(); }
    else restart();
  });
  $('undo').addEventListener('click', () => { S.done = S.done.filter(d => d !== q().id); S.phase = 'question'; commit(); });
  async function copy(b) {
    const t = b.textContent;
    try { await navigator.clipboard.writeText(joinUrl); b.textContent = 'コピーしました'; } catch (e) { b.textContent = 'コピーできませんでした'; }
    setTimeout(() => { b.textContent = t; }, 1800);
  }
  $('copy').addEventListener('click', e => copy(e.currentTarget));
  $('stage').addEventListener('click', e => {
    const c = e.target.closest('[data-copy]');
    if (c) copy(c);
    if (e.target.id === 'url') e.target.select();
  });

  // ---- 問題と設定 ----
  const locked = i => S.phase !== 'lobby' && i <= S.i; // 出題済みの問題は、並べ替えと削除をしない
  function drawDlg() {
    $('qs').innerHTML = S.questions.map((x, i) => `<fieldset data-i="${i}"><legend>第${i + 1}問</legend>
<textarea id="t${x.id}" data-f="text" rows="2" aria-label="問題文" placeholder="問題文。空欄は［　］と書くと枠になります">${esc(x.text)}</textarea>
${x.choices.map((c, j) => `<div class="opt"><label><input type="checkbox" id="r${x.id}${j}" data-a="${j}" ${x.answer.includes(j) ? 'checked' : ''}>正解</label><input type="text" id="c${x.id}${j}" data-c="${j}" aria-label="選択肢${j + 1}" placeholder="選択肢${j + 1}" value="${esc(c)}"></div>`).join('')}
<div class="row"><button type="button" data-act="up" ${i === 0 || locked(i - 1) ? 'disabled' : ''}>上へ</button><button type="button" data-act="down" ${i === S.questions.length - 1 || locked(i) ? 'disabled' : ''}>下へ</button><button type="button" data-act="more" ${x.choices.length >= 6 || locked(i) ? 'disabled' : ''}>選択肢を増やす</button><button type="button" data-act="less" ${x.choices.length <= 2 || locked(i) ? 'disabled' : ''}>選択肢を減らす</button><button type="button" data-act="del" ${locked(i) ? 'disabled' : ''}>この問題を削除</button></div></fieldset>`).join('');
    $('ps').innerHTML = Object.entries(S.players).map(([id, p]) => `<div class="row"><strong>${esc(p.name)}</strong><button type="button" data-kick="${id}">参加を取り消す</button></div>`).join('');
    $('maxmsg').textContent = `満点は、半年未満の人が${maxScore()}点、半年以上の人が${START_SENIOR + S.questions.length}点です（全${S.questions.length}問）。`;
  }
  $('open').addEventListener('click', () => { $('dlgerr').textContent = ''; drawDlg(); $('dlg').showModal(); });
  $('close').addEventListener('click', () => $('dlg').close());
  $('qs').addEventListener('input', e => {
    const x = S.questions[e.target.closest('fieldset').dataset.i], d = e.target.dataset;
    if (d.f) x.text = e.target.value;
    else if (d.c) x.choices[d.c] = e.target.value;
    else if (d.a) x.answer = e.target.checked ? [...x.answer, +d.a].sort() : x.answer.filter(v => v !== +d.a);
    S.edited = true; commit();
  });
  $('qs').addEventListener('click', e => {
    const act = e.target.dataset.act;
    if (!act) return;
    const i = +e.target.closest('fieldset').dataset.i, L = S.questions, x = L[i];
    if (act === 'del') {
      if (x.text.trim() && e.target.textContent !== '本当に削除する') { e.target.textContent = '本当に削除する'; return; }
      L.splice(i, 1);
    } else if (act === 'more') x.choices.push('');
    else if (act === 'less') { x.choices.pop(); x.answer = x.answer.filter(v => v < x.choices.length); }
    else { const j = act === 'up' ? i - 1 : i + 1; [L[i], L[j]] = [L[j], L[i]]; }
    S.edited = true; commit(); drawDlg();
  });
  $('restore').addEventListener('click', () => {
    if (S.phase !== 'lobby') { $('dlgerr').textContent = 'ゲーム中は戻せません。この画面を閉じて、右上の「リセット」を押してください。'; return; }
    S.edited = false; S.ver = ''; refill(); $('dlgerr').textContent = '用意された問題に戻しました。'; commit(); drawDlg();
  });
  $('add').addEventListener('click', () => { const x = newQ(); S.questions.push(x); S.edited = true; commit(); drawDlg(); $('t' + x.id).focus(); });
  $('ps').addEventListener('click', e => {
    const id = e.target.dataset.kick;
    if (!id) return;
    delete S.players[id]; S.removed.push(id); net?.clear('p/' + id); commit(); drawDlg();
  });
  // 全員の登録・回答・点数を消して、登録の画面からやり直す
  $('reset').addEventListener('click', () => {
    const n = Object.keys(S.players).length;
    $('rmsg').textContent = `${n ? `参加者${n}人の` : ''}登録、回答、点数をすべて消します。参加者の画面は登録に戻り、第1問から始められます。`;
    $('rdlg').showModal();
  });
  $('rno').addEventListener('click', () => $('rdlg').close());
  $('ryes').addEventListener('click', () => { $('rdlg').close(); restart(); });
  $('save').addEventListener('click', () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify({ questions: S.questions }, null, 2)], { type: 'application/json' }));
    a.download = '研修クイズの問題.json'; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  });
  $('load').addEventListener('click', () => $('file').click());
  $('file').addEventListener('change', async e => {
    const f = e.target.files[0];
    e.target.value = '';
    if (!f) return;
    if (S.phase !== 'lobby') { $('dlgerr').textContent = 'ゲーム中は読み込めません。この画面を閉じて、右上の「リセット」を押してください。'; return; }
    try {
      takeIn(JSON.parse(await f.text())); S.edited = true;
      $('dlgerr').textContent = ''; commit(); drawDlg();
    } catch (err) { $('dlgerr').textContent = 'このファイルは読み込めませんでした。「問題をファイルに保存」で作ったファイルを選んでください。'; }
  });

  // 問題データを取り込む。形が違えば例外を投げ、いまの問題は変えない
  function takeIn(d) {
    const qs = d.questions.map(x => {
      const choices = x.choices.map(String).slice(0, 6);
      if (choices.length < 2) throw new Error('choices');
      return newQ(String(x.text), choices, [x.answer ?? []].flat().filter(v => Number.isInteger(v) && v >= 0 && v < choices.length).sort());
    });
    if (!qs.length) throw new Error('empty');
    S.questions = qs;
  }
  // 用意された問題（vault.js）が新しくなっていたら入れ替える。画面で編集した問題は上書きしない
  function refill() {
    if (S.edited || S.ver === bank.ver) return;
    takeIn(bank); S.ver = bank.ver;
  }

  function start() {
    if (S.phase === 'lobby') refill();
    commit();
    Quiz.connect({ code: S.code, token: bank.token, topics: ['p/+'], onStatus: s => { online = s; draw(); }, onMessage: receive }).then(n => { net = n; publish(); });
    // 途中で切れた参加者が追いつけるよう、いまの状態を送り続ける
    setInterval(publish, 4000);
  }
  // 管理者画面を2つ開くと状態がぶつかるので、後から開いた方に引き継いで、前の方は止める
  if (!navigator.locks) start();
  else navigator.locks.request(KEY, { steal: true }, () => { start(); return new Promise(() => {}); }).catch(() => {
    dead = true;
    for (const d of [$('dlg'), $('rdlg')]) if (d.open) d.close();
    document.querySelector('.host').innerHTML = '<section class="stage"><p class="q">新しく開いた管理者画面に切り替わりました</p><p>このタブは閉じてください。</p></section>';
  });
});

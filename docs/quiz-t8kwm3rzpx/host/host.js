/* 管理者画面。ゲームの進行と採点はすべてここで行い、参加者には表示用の内容だけを送る。
   正解は発表するまで参加者へ送らない。 */
{
  const { esc, qText, runner, hex, START } = Quiz;
  const $ = id => document.getElementById(id);
  const KEY = 'stella-quiz-host';
  const newQ = (text = '', choices = ['', '', '', '']) => ({ id: hex(4), text, choices, answer: null });
  const fresh = () => ({ game: hex(4), phase: 'lobby', i: 0, players: {}, removed: [], done: [] });
  let S;
  try { S = JSON.parse(localStorage.getItem(KEY)); } catch (e) { S = null; }
  if (!S?.code) S = {
    code: hex(24), rev: 0, goal: 7, ...fresh(),
    questions: [newQ('2026年卒でも応募可能なのは［　　］である。', ['ATカーニー', 'BCG', 'ベイン', 'フィールドマネジメント'])],
  };
  let dead = false, net = null, online = false, armed = false, saveErr = false, stageHtml = '';
  const joinUrl = new URL('../#' + S.code, location.href).href;
  const q = () => S.questions[S.i];
  const ready = x => x.text.trim() && x.choices.filter(c => c.trim()).length >= 2 && x.choices.every(c => c.trim());

  // 発表済みの問題だけで採点する。正解を直すと点数も自動で直る
  function standings() {
    const list = Object.entries(S.players).map(([id, p]) => {
      let score = p.senior ? START : 0, right = 0, at = null;
      S.done.forEach((qid, n) => {
        const x = S.questions.find(v => v.id === qid);
        if (x && x.answer != null && p.ans[qid] === x.answer) { score++; right++; }
        if (at == null && score >= S.goal) at = n;
      });
      const cur = q() && p.ans[q().id];
      return { id, name: p.name, senior: p.senior, color: p.color, score, right, at, goal: at != null, c: cur ?? null, ok: cur != null && cur === q()?.answer };
    });
    // 先にゴールした人が上。未ゴールは点数順。同じなら同順位
    const v = p => p.goal ? 100000 - p.at : p.score;
    for (const p of list) p.rank = 1 + list.filter(o => v(o) > v(p)).length;
    return list;
  }

  function publish() {
    if (!net || dead) return;
    const x = q(), show = S.phase === 'question' || S.phase === 'reveal', open = S.phase === 'reveal';
    net.publish('s', {
      rev: S.rev, game: S.game, phase: S.phase, goal: S.goal, removed: S.removed,
      no: show ? S.i + 1 : 0, total: S.questions.length,
      q: show ? { id: x.id, text: x.text, choices: x.choices } : null,
      answer: open ? x.answer : null,
      players: standings().map(({ id, name, senior, color, score, rank, goal, c, ok }) => ({ id, name, senior, color, score, rank, goal, ...(open ? { c, ok } : {}) })),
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
    if (S.phase === 'question' && m.ans && m.ans.q === x.id && Number.isInteger(m.ans.c) && m.ans.c >= 0 && m.ans.c < x.choices.length) p.ans[x.id] = m.ans.c;
    commit();
  }

  const lanes = new Map();
  function drawRace(list) {
    const pos = n => Math.min(100, Math.max(0, (n - START) / (S.goal - START) * 100));
    const span = S.goal - START, step = span > 24 ? 5 : span > 14 ? 2 : 1;
    const marks = [];
    for (let n = START; n < S.goal; n++) if (n === 0 || n === START || (n - START) % step === 0 && S.goal - n >= step && Math.abs(n) >= step) marks.push(n);
    $('ax').innerHTML = marks.map(n => `<span style="left:${pos(n)}%">${n}</span>`).join('') + '<span style="left:100%">ゴール</span>';
    const box = $('lanes');
    for (const [id, el] of lanes) if (!list.some(p => p.id === id)) { el.remove(); lanes.delete(id); }
    box.querySelectorAll('.empty').forEach(e => e.remove());
    for (const p of list) {
      let el = lanes.get(p.id);
      if (!el) {
        el = document.createElement('div');
        el.className = 'lane';
        el.innerHTML = `<div class="who"><span class="rk"></span><span class="nm"><span></span><i></i></span><span class="sc"></span></div><div class="course"><div class="run"><div class="ticks"></div><div class="runner">${runner(p.color)}<span class="pop" hidden></span></div></div></div>`;
        el.querySelector('.nm span').textContent = p.name;
        el.querySelector('.runner').style.left = pos(p.score) + '%';
        el.dataset.score = p.score;
        lanes.set(p.id, el); box.append(el);
      }
      el.querySelector('.rk').textContent = S.phase === 'lobby' ? '' : p.rank + '位';
      el.querySelector('.sc').textContent = p.score;
      el.querySelector('.nm i').textContent = (p.senior ? '半年以上' : '半年未満') + (S.phase === 'lobby' ? '' : ` 正解${p.right}問`);
      el.querySelector('.ticks').innerHTML = marks.map(n => `<span class="tick" style="left:${pos(n)}%"></span>`).join('');
      const r = el.querySelector('.runner'), pop = el.querySelector('.pop');
      r.style.left = pos(p.score) + '%';
      r.classList.toggle('flip', pos(p.score) > 75);
      if (+el.dataset.score !== p.score) {
        el.dataset.score = p.score;
        r.classList.remove('go'); void r.offsetWidth; r.classList.add('go');
      }
      const text = S.phase === 'question' ? (p.c != null ? '回答済み' : '') : S.phase === 'reveal' ? (p.goal ? 'ゴール！' : p.ok ? '正解 +1' : p.c == null ? '未回答' : '不正解') : S.phase === 'final' && p.goal ? 'ゴール！' : '';
      pop.hidden = !text; pop.textContent = text;
      pop.classList.toggle('ng', S.phase === 'reveal' && !p.ok && !p.goal);
    }
    if (S.phase === 'lobby') for (let n = list.length; n < 5; n++) box.insertAdjacentHTML('beforeend', '<div class="lane empty"><div class="who"><span class="nm">参加待ち</span></div><div class="course"></div></div>');
  }

  function drawStage(list) {
    const x = q();
    let h;
    if (S.phase === 'lobby') {
      h = `<p class="no">参加者を待っています</p><p class="q">URLを開いて、ユーザー名を入れてください</p><div class="join"><input type="text" id="url" readonly aria-label="参加用URL" value="${esc(joinUrl)}"><button type="button" data-copy>コピー</button></div>`;
    } else if (S.phase === 'final') {
      h = `<p class="no">最終結果</p><p class="q">優勝は ${list.filter(p => p.rank === 1).map(p => esc(p.name) + 'さん').join('、')}！</p><div class="podium">${[...list].sort((a, b) => a.rank - b.rank).map(p => `<span>${p.rank}位 ${esc(p.name)} ${p.score}点</span>`).join('')}</div>`;
    } else {
      const open = S.phase === 'reveal';
      h = `<p class="no">第${S.i + 1}問（全${S.questions.length}問）</p><p class="q">${qText(x.text)}</p><ul class="choices">` + x.choices.map((c, i) => {
        const n = list.filter(p => p.c === i).length;
        const inner = `<b>${i + 1}</b><span>${esc(c)}</span>`;
        if (open) return `<li><div class="choice ${i === x.answer ? 'right' : 'dim'}">${inner}<small>${i === x.answer ? '正解 ' : ''}${n}人</small></div></li>`;
        return armed ? `<li><button type="button" class="choice" data-right="${i}">${inner}</button></li>` : `<li><div class="choice">${inner}</div></li>`;
      }).join('') + '</ul>';
    }
    if (h !== stageHtml) $('stage').innerHTML = stageHtml = h;
  }

  function draw() {
    if (dead) return;
    const list = standings(), x = q(), n = list.length, a = list.filter(p => p.c != null).length;
    drawStage(list); drawRace(list);
    $('net').textContent = online ? '接続済み' : '接続中';
    $('net').classList.toggle('on', online);
    const bad = S.questions.findIndex(v => !ready(v)), lastQ = S.i >= S.questions.length - 1, b = $('next');
    $('undo').hidden = S.phase !== 'reveal';
    b.disabled = false;
    let msg;
    if (S.phase === 'lobby') {
      b.textContent = '第1問を出す';
      b.disabled = !n || bad >= 0 || !S.questions.length;
      msg = !S.questions.length ? '「問題と設定」で問題を追加してください' : bad >= 0 ? `第${bad + 1}問に空欄があります。「問題と設定」で入力してください` : n ? `${n}人が参加しています` : '参加者が入ると始められます';
    } else if (S.phase === 'question') {
      b.textContent = '正解を発表'; b.disabled = armed;
      msg = armed ? '正解の選択肢をクリックしてください' : `${n}人中 ${a}人が回答済み`;
    } else if (S.phase === 'reveal') {
      b.textContent = lastQ ? '最終結果を見る' : '次の問題へ';
      if (!lastQ && !ready(S.questions[S.i + 1])) { b.disabled = true; msg = `第${S.i + 2}問に空欄があります`; } else msg = `${n}人中 ${list.filter(p => p.ok).length}人が正解`;
    } else { b.textContent = 'もう一度あそぶ'; msg = 'おつかれさまでした'; }
    $('msg').textContent = saveErr ? 'このブラウザに保存できません。画面を閉じないでください' : msg;
  }

  const reveal = () => { armed = false; S.phase = 'reveal'; if (!S.done.includes(q().id)) S.done.push(q().id); commit(); };
  function restart() {
    for (const id of Object.keys(S.players)) net?.clear('p/' + id);
    Object.assign(S, fresh()); armed = false; commit();
  }
  $('next').addEventListener('click', () => {
    if (S.phase === 'lobby') { S.phase = 'question'; S.i = 0; commit(); }
    else if (S.phase === 'question') { if (q().answer == null) { armed = true; draw(); } else reveal(); }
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
    const r = e.target.closest('[data-right]'), c = e.target.closest('[data-copy]');
    if (r && armed) { q().answer = +r.dataset.right; reveal(); }
    if (c) copy(c);
    if (e.target.id === 'url') e.target.select();
  });

  // ---- 問題と設定 ----
  let resetArmed = false;
  const locked = i => S.phase !== 'lobby' && i <= S.i; // 出題済みの問題は、並べ替えと削除をしない
  function goalMsg() {
    const n = S.questions.length;
    $('goalmsg').textContent = `ゴールに必要な正解数: 半年未満 ${S.goal}問、半年以上 ${S.goal - START}問（いま全${n}問${n < S.goal - START ? '。半年以上の人は届きません' : ''}）`;
  }
  function drawDlg() {
    $('qs').innerHTML = S.questions.map((x, i) => `<fieldset data-i="${i}"><legend>第${i + 1}問</legend>
<textarea id="t${x.id}" data-f="text" rows="2" aria-label="問題文" placeholder="問題文。空欄は［　］と書くと枠になります">${esc(x.text)}</textarea>
${x.choices.map((c, j) => `<div class="opt"><label><input type="radio" id="r${x.id}${j}" name="a${x.id}" data-a="${j}" ${x.answer === j ? 'checked' : ''}>正解</label><input type="text" id="c${x.id}${j}" data-c="${j}" aria-label="選択肢${j + 1}" placeholder="選択肢${j + 1}" value="${esc(c)}"></div>`).join('')}
<div class="row"><button type="button" data-act="up" ${i === 0 || locked(i - 1) ? 'disabled' : ''}>上へ</button><button type="button" data-act="down" ${i === S.questions.length - 1 || locked(i) ? 'disabled' : ''}>下へ</button><button type="button" data-act="more" ${x.choices.length >= 6 || locked(i) ? 'disabled' : ''}>選択肢を増やす</button><button type="button" data-act="less" ${x.choices.length <= 2 || locked(i) ? 'disabled' : ''}>選択肢を減らす</button><button type="button" data-act="del" ${locked(i) ? 'disabled' : ''}>この問題を削除</button></div></fieldset>`).join('');
    $('ps').innerHTML = Object.entries(S.players).map(([id, p]) => `<div class="row"><strong>${esc(p.name)}</strong><button type="button" data-kick="${id}">参加を取り消す</button></div>`).join('');
    $('goal').value = S.goal; goalMsg();
    resetArmed = false; $('reset').textContent = 'ゲームを最初からにする';
  }
  $('open').addEventListener('click', () => { $('dlgerr').textContent = ''; drawDlg(); $('dlg').showModal(); });
  $('close').addEventListener('click', () => $('dlg').close());
  $('qs').addEventListener('input', e => {
    const x = S.questions[e.target.closest('fieldset').dataset.i], d = e.target.dataset;
    if (d.f) x.text = e.target.value;
    else if (d.c) x.choices[d.c] = e.target.value;
    else if (d.a) x.answer = +d.a;
    commit();
  });
  $('qs').addEventListener('click', e => {
    const act = e.target.dataset.act;
    if (!act) return;
    const i = +e.target.closest('fieldset').dataset.i, L = S.questions, x = L[i];
    if (act === 'del') {
      if (x.text.trim() && e.target.textContent !== '本当に削除する') { e.target.textContent = '本当に削除する'; return; }
      L.splice(i, 1);
    } else if (act === 'more') x.choices.push('');
    else if (act === 'less') { x.choices.pop(); if (x.answer >= x.choices.length) x.answer = null; }
    else { const j = act === 'up' ? i - 1 : i + 1; [L[i], L[j]] = [L[j], L[i]]; }
    commit(); drawDlg();
  });
  $('add').addEventListener('click', () => { const x = newQ(); S.questions.push(x); commit(); drawDlg(); $('t' + x.id).focus(); });
  $('goal').addEventListener('change', e => { S.goal = Math.min(50, Math.max(1, Math.round(+e.target.value) || 7)); e.target.value = S.goal; commit(); goalMsg(); });
  $('ps').addEventListener('click', e => {
    const id = e.target.dataset.kick;
    if (!id) return;
    delete S.players[id]; S.removed.push(id); net?.clear('p/' + id); commit(); drawDlg();
  });
  $('reset').addEventListener('click', e => {
    if (!resetArmed) { resetArmed = true; e.target.textContent = '本当に最初からにする'; return; }
    restart(); $('dlg').close();
  });
  $('save').addEventListener('click', () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify({ goal: S.goal, questions: S.questions }, null, 2)], { type: 'application/json' }));
    a.download = '研修クイズの問題.json'; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  });
  $('load').addEventListener('click', () => $('file').click());
  $('file').addEventListener('change', async e => {
    const f = e.target.files[0];
    e.target.value = '';
    if (!f) return;
    if (S.phase !== 'lobby') { $('dlgerr').textContent = 'ゲーム中は読み込めません。先に「ゲームを最初からにする」を押してください。'; return; }
    try {
      takeIn(JSON.parse(await f.text()));
      $('dlgerr').textContent = ''; commit(); drawDlg();
    } catch (err) { $('dlgerr').textContent = 'このファイルは読み込めませんでした。「問題をファイルに保存」で作ったファイルを選んでください。'; }
  });

  // 問題データを取り込む。形が違えば例外を投げ、いまの問題は変えない
  function takeIn(d) {
    const qs = d.questions.map(x => {
      const choices = x.choices.map(String).slice(0, 6);
      if (choices.length < 2) throw new Error('choices');
      return { ...newQ(String(x.text), choices), answer: Number.isInteger(x.answer) && x.answer >= 0 && x.answer < choices.length ? x.answer : null };
    });
    if (!qs.length) throw new Error('empty');
    S.questions = qs; S.goal = Math.min(50, Math.max(1, Math.round(+d.goal) || 7));
  }
  // host/#q=… のリンクで開いたら、# 以降に入っている問題（base64url の JSON）を取り込む。
  // # 以降はサーバーへ送られず、公開リポジトリにも残らない
  function takeInFromLink() {
    const m = /^#q=([\w-]+)$/.exec(location.hash);
    if (!m) return;
    // 画面共有で正解の入ったURLが見えないよう、先にアドレス欄から消す
    history.replaceState(null, '', location.pathname);
    if (S.phase !== 'lobby' && !confirm('ゲームの途中です。最初からにして、リンクの問題に入れ替えますか？')) return;
    try {
      takeIn(JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(m[1].replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0)))));
      if (S.phase !== 'lobby') Object.assign(S, fresh());
    } catch (e) { alert('リンクから問題を読み込めませんでした。リンクが途中で切れていないか確認してください。'); }
  }

  function start() {
    takeInFromLink();
    addEventListener('hashchange', () => { takeInFromLink(); armed = false; commit(); });
    commit();
    Quiz.connect({ code: S.code, topics: ['p/+'], onStatus: s => { online = s; draw(); }, onMessage: receive }).then(n => { net = n; publish(); });
    // 途中で切れた参加者が追いつけるよう、いまの状態を送り続ける
    setInterval(publish, 4000);
  }
  // 管理者画面を2つ開くと状態がぶつかるので、後から開いた方に引き継いで、前の方は止める
  if (!navigator.locks) start();
  else navigator.locks.request(KEY, { steal: true }, () => { start(); return new Promise(() => {}); }).catch(() => {
    dead = true;
    if ($('dlg').open) $('dlg').close();
    document.querySelector('.host').innerHTML = '<section class="stage"><p class="q">新しく開いた管理者画面に切り替わりました</p><p>このタブは閉じてください。</p></section>';
  });
}

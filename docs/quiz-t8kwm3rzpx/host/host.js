/* 管理者画面。ゲームの進行と採点はすべてここで行い、参加者には表示用の内容だけを送る。
   正解は発表するまで参加者へ送らない。 */
Quiz.unlock('host').then(bank => {
  const { esc, qText, climber, hex, same, START_SENIOR, START_JUNIOR } = Quiz;
  const $ = id => document.getElementById(id);
  const KEY = 'stella-quiz-host2';
  const newQ = (text = '', choices = ['', '', '', ''], answer = []) => ({ id: hex(4), text, choices, answer });
  const fresh = () => ({ game: hex(4), phase: 'lobby', i: 0, players: {}, removed: [], done: [] });
  let S;
  try { S = JSON.parse(localStorage.getItem(KEY)); localStorage.removeItem('stella-quiz-host'); } catch (e) { S = null; }
  if (!S?.code) S = { code: hex(24), rev: 0, goal: 10, ver: '', edited: false, questions: [], ...fresh() };
  let dead = false, net = null, online = false, saveErr = false, stageHtml = '';
  const joinUrl = new URL('../#' + S.code, location.href).href;
  const q = () => S.questions[S.i];
  const ready = x => x.text.trim() && x.choices.filter(c => c.trim()).length >= 2 && x.choices.every(c => c.trim()) && x.answer.length > 0;

  // 発表済みの問題だけで採点する。正解を直すと点数も自動で直る
  function standings() {
    const list = Object.entries(S.players).map(([id, p]) => {
      let score = p.senior ? START_SENIOR : START_JUNIOR, right = 0, at = null;
      S.done.forEach((qid, n) => {
        const x = S.questions.find(v => v.id === qid);
        if (x && x.answer.length && same(p.ans[qid], x.answer)) { score++; right++; }
        if (at == null && score >= S.goal) at = n;
      });
      const cur = q() && p.ans[q().id];
      return { id, name: p.name, senior: p.senior, color: p.color, score, right, at, goal: at != null, c: cur ?? null, ok: !!cur && same(cur, q().answer) };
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
      q: show ? { id: x.id, text: x.text, choices: x.choices, multi: x.answer.length > 1 } : null,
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
    const c = m.ans?.c;
    if (S.phase === 'question' && m.ans?.q === x.id && Array.isArray(c) && c.length && new Set(c).size === c.length && c.every(v => Number.isInteger(v) && v >= 0 && v < x.choices.length)) p.ans[x.id] = c;
    commit();
  }

  const lanes = new Map();
  function drawRace(list) {
    const pos = n => Math.min(100, Math.max(0, n / S.goal * 100));
    const step = S.goal > 24 ? 5 : S.goal > 14 ? 2 : 1;
    let ax = '<span style="bottom:100%"><b>ゴール</b></span>';
    for (let n = 0; n < S.goal; n += step) if (S.goal - n >= step) ax += `<span style="bottom:${pos(n)}%">${n}点</span>`;
    $('ax').innerHTML = ax;
    const box = $('race');
    for (const [id, el] of lanes) if (!list.some(p => p.id === id)) { el.remove(); lanes.delete(id); }
    box.querySelectorAll('.empty').forEach(e => e.remove());
    for (const p of list) {
      let el = lanes.get(p.id);
      if (!el) {
        el = document.createElement('div');
        el.className = 'lane';
        el.innerHTML = `<div class="course"><div class="run"><div class="ladder"></div><div class="climber">${climber(p.color)}<span class="pop" hidden></span></div></div></div><div class="who"><span class="nm"></span><span class="sc"></span><span class="sub"></span></div>`;
        el.querySelector('.nm').textContent = p.name;
        el.querySelector('.climber').style.bottom = pos(p.score) + '%';
        el.dataset.score = p.score;
        lanes.set(p.id, el); box.append(el);
      }
      el.querySelector('.sc').textContent = p.score + '点';
      el.querySelector('.sub').textContent = S.phase === 'lobby' ? (p.senior ? '半年以上' : '半年未満') : `${p.rank}位 正解${p.right}問`;
      el.querySelector('.ladder').style.setProperty('--n', S.goal);
      const r = el.querySelector('.climber'), pop = el.querySelector('.pop');
      r.style.bottom = pos(p.score) + '%';
      if (+el.dataset.score !== p.score) {
        el.dataset.score = p.score;
        r.classList.remove('go'); void r.offsetWidth; r.classList.add('go');
      }
      const text = S.phase === 'question' ? (p.c ? '回答済み' : '') : S.phase === 'reveal' ? (p.goal ? 'ゴール！' : p.ok ? '正解 +1' : p.c ? '不正解' : '未回答') : S.phase === 'final' && p.goal ? 'ゴール！' : '';
      pop.hidden = !text; pop.textContent = text;
      pop.classList.toggle('ng', S.phase === 'reveal' && !p.ok && !p.goal);
    }
    if (S.phase === 'lobby') for (let n = list.length; n < 5; n++) box.insertAdjacentHTML('beforeend', `<div class="lane empty"><div class="course"><div class="run"><div class="ladder" style="--n:${S.goal}"></div></div></div><div class="who"><span class="nm">参加待ち</span></div></div>`);
  }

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
  let resetArmed = false;
  const locked = i => S.phase !== 'lobby' && i <= S.i; // 出題済みの問題は、並べ替えと削除をしない
  function goalMsg() {
    const n = S.questions.length;
    $('goalmsg').textContent = `ゴールに必要な正解数: 半年未満 ${Math.max(0, S.goal - START_JUNIOR)}問、半年以上 ${S.goal - START_SENIOR}問（いま全${n}問${n < S.goal - START_SENIOR ? '。半年以上の人は届きません' : ''}）`;
  }
  function drawDlg() {
    $('qs').innerHTML = S.questions.map((x, i) => `<fieldset data-i="${i}"><legend>第${i + 1}問</legend>
<textarea id="t${x.id}" data-f="text" rows="2" aria-label="問題文" placeholder="問題文。空欄は［　］と書くと枠になります">${esc(x.text)}</textarea>
${x.choices.map((c, j) => `<div class="opt"><label><input type="checkbox" id="r${x.id}${j}" data-a="${j}" ${x.answer.includes(j) ? 'checked' : ''}>正解</label><input type="text" id="c${x.id}${j}" data-c="${j}" aria-label="選択肢${j + 1}" placeholder="選択肢${j + 1}" value="${esc(c)}"></div>`).join('')}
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
    if (S.phase !== 'lobby') { $('dlgerr').textContent = 'ゲーム中は戻せません。先に「ゲームを最初からにする」を押してください。'; return; }
    S.edited = false; S.ver = ''; refill(); $('dlgerr').textContent = '用意された問題に戻しました。'; commit(); drawDlg();
  });
  $('add').addEventListener('click', () => { const x = newQ(); S.questions.push(x); S.edited = true; commit(); drawDlg(); $('t' + x.id).focus(); });
  $('goal').addEventListener('change', e => { S.goal = Math.min(50, Math.max(START_JUNIOR + 1, Math.round(+e.target.value) || 10)); S.edited = true; e.target.value = S.goal; commit(); goalMsg(); });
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
    S.questions = qs; S.goal = Math.min(50, Math.max(START_JUNIOR + 1, Math.round(+d.goal) || 10));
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
    if ($('dlg').open) $('dlg').close();
    document.querySelector('.host').innerHTML = '<section class="stage"><p class="q">新しく開いた管理者画面に切り替わりました</p><p>このタブは閉じてください。</p></section>';
  });
});

/* 参加者画面 */
{
  const { esc, qText, runner, COLORS, START } = Quiz;
  const $ = id => document.getElementById(id);
  const code = location.hash.slice(1).toLowerCase();
  const KEY = 'stella-quiz-me-' + code.slice(0, 16);
  // タブごとに別の参加者になれるよう sessionStorage を優先し、閉じても戻れるよう localStorage にも残す
  const read = s => { try { return JSON.parse(s().getItem(KEY)); } catch (e) { return null; } };
  const store = () => { for (const s of [() => sessionStorage, () => localStorage]) try { s().setItem(KEY, JSON.stringify(me)); } catch (e) { /* 保存できなくても続ける */ } };
  let me = read(() => sessionStorage), old = read(() => localStorage);
  let st = null, net = null, heard = 0, online = false, shown = '', joining = false;

  const push = () => { me.rev = Math.max(Date.now(), (me.rev || 0) + 1); store(); net.publish('p/' + me.id, me); };
  const joined = () => me && st && me.game === st.game;
  const mine = () => joined() && st.players.find(p => p.id === me.id);

  const choices = (sel, right, locked) => '<ul class="choices">' + st.q.choices.map((c, i) => {
    const cls = ['choice', i === sel && 'mine', right != null && (i === right ? 'right' : 'dim')].filter(Boolean).join(' ');
    return `<li><button type="button" class="${cls}" data-c="${i}" aria-pressed="${i === sel}" ${locked ? 'disabled style="opacity:' + (right != null && i !== right ? .5 : 1) + '"' : ''}><b>${i + 1}</b><span>${esc(c)}</span></button></li>`;
  }).join('') + '</ul>';

  function view() {
    if (!st) return `<h2>${online ? '管理者の画面を待っています' : '接続しています'}</h2><p>管理者が画面を開くと、自動で始まります。このままお待ちください。</p>`;
    const p = mine();
    if (st.removed.includes(me?.id)) return '<h2>参加が取り消されました</h2><p>管理者に確認してください。</p>';
    if (!p) return '<h2>参加の手続き中です</h2><p>管理者の画面に届くまで、少しお待ちください。</p>';
    const no = st.no ? `<p><strong>第${st.no}問</strong>（全${st.total}問）</p>` : '';
    if (st.phase === 'lobby') return `<div class="hero">${runner(p.color)}</div><h2>${esc(p.name)}さん、参加できました</h2><p>${p.score}点からスタートします。第1問が出るまでお待ちください。</p>`;
    if (st.phase === 'question') {
      const a = me.ans?.q === st.q.id ? me.ans.c : null, got = (st.acks[me.id] || 0) >= me.rev;
      return `${no}<h2>${qText(st.q.text)}</h2>${choices(a, null, false)}<p><strong>${a == null ? '答えを1つ選んでください。' : got ? '回答しました。発表までは選び直せます。' : '送信しています…'}</strong></p>`;
    }
    if (st.phase === 'reveal') {
      const r = p.c == null ? ['ng', '時間切れ'] : p.ok ? ['ok', '正解！ +1点'] : ['ng', '残念、不正解'];
      return `${no}<p class="result ${r[0]}">${r[1]}</p><h2>${qText(st.q.text)}</h2>${choices(p.c, st.answer, true)}<p><strong>${p.goal ? 'ゴールしました！' : `いま${p.score}点。ゴールまであと${st.goal - p.score}点です。`}</strong></p>`;
    }
    return `<div class="hero">${runner(p.color)}</div><p class="result">${p.rank}位</p><h2>${esc(p.name)}さんは${p.score}点でした</h2><p>${p.goal ? 'ゴール達成です。おつかれさまでした。' : 'おつかれさまでした。'}</p>`;
  }

  function draw() {
    const alive = online && Date.now() - heard < 90000;
    $('net').textContent = !online ? '接続中' : st && !alive ? '管理者の画面と切れています' : '接続済み';
    $('net').classList.toggle('on', alive);
    const need = !!st && !joined();
    if (need && $('join').hidden) {
      // 前のゲームの名前を入れておく
      const prev = me || old;
      if (prev && !$('name').value) $('name').value = prev.name;
      const back = !me && old && old.game === st.game;
      $('resume').hidden = !back;
      if (back) $('resume').textContent = old.name + 'さんとして続ける';
    }
    $('join').hidden = !need;
    $('card').hidden = need;
    if (!need) {
      const h = view();
      if (h !== shown) {
        const f = document.activeElement?.dataset?.c;
        $('card').innerHTML = shown = h;
        if (f != null) $('card').querySelector(`[data-c="${f}"]`)?.focus();
      }
    }
    const show = joined() && !!mine() && st.phase !== 'lobby';
    $('mini').hidden = !show;
    if (show) $('mini').innerHTML = [...st.players].sort((a, b) => a.rank - b.rank).map(p => {
      const w = Math.min(100, Math.max(3, (p.score - START) / (st.goal - START) * 100));
      return `<div class="r ${p.id === me.id ? 'me' : ''}"><span>${p.rank}位</span><span>${esc(p.name)}</span><span class="t"><i style="width:${w}%;background:${COLORS[p.color % COLORS.length]}"></i></span><span>${p.score}</span></div>`;
    }).join('');
  }

  $('card').addEventListener('click', e => {
    const b = e.target.closest('[data-c]');
    if (!b || st?.phase !== 'question' || !joined()) return;
    const c = +b.dataset.c;
    if (me.ans?.q === st.q.id && me.ans.c === c) return;
    me.ans = { q: st.q.id, c };
    push(); draw();
  });
  $('join').addEventListener('submit', e => {
    e.preventDefault();
    const name = $('name').value.trim(), t = document.querySelector('[name=ten]:checked');
    if (!name || !t || !st) return;
    me = { id: Quiz.hex(8), game: st.game, name, senior: t.value === 'senior', ans: null, rev: 0 };
    push(); draw();
  });
  $('resume').addEventListener('click', () => { me = old; push(); draw(); });

  if (!/^[0-9a-f]{48}$/.test(code)) {
    $('card').innerHTML = '<h2>参加用のURLではありません</h2><p>管理者から届いたURLを、最後まで全部コピーして開いてください。</p>';
    $('net').hidden = true;
  } else {
    draw();
    Quiz.connect({
      code, topics: ['s'],
      onStatus: s => { online = s; draw(); },
      onMessage: (t, m) => {
        if (st && m.rev < st.rev) return;
        heard = Date.now();
        st = m;
        // 管理者側に届いていない回答は、届くまで送り直す
        if (joined() && net && !st.removed.includes(me.id) && (st.acks[me.id] || 0) < me.rev) net.publish('p/' + me.id, me);
        draw();
      },
    }).then(n => { net = n; });
    setInterval(draw, 10000);
    addEventListener('hashchange', () => location.reload());
  }
}

/* 研修クイズの共通部品: 画面どうしの通信、パスワード、登る人の絵。
   通信は公開の MQTT 中継サービスを通る。中身は参加URLの # 以降にある鍵で暗号化するので、
   中継側から名前・問題・回答は読めない（# 以降はサーバーへ送られない）。
   1つが止まっても続けられるように、複数の中継へ同時に流す。 */
const Quiz = (() => {
  const BROKERS = ['wss://broker.emqx.io:8084/mqtt', 'wss://broker.hivemq.com:8884/mqtt', 'wss://test.mosquitto.org:8081/mqtt'];
  const PREFIX = 'stella-quiz2/';
  const COLORS = ['#2f6fed', '#ffd23f', '#1fa37a', '#8a4fd3', '#ff8fb1', '#16b5c9', '#f4f1ea', '#ff9f1c', '#3b3f58', '#a3d944'];
  const hex = n => [...crypto.getRandomValues(new Uint8Array(n))].map(b => b.toString(16).padStart(2, '0')).join('');
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
  // 問題文の［　］や（　）、＿＿ を空欄の枠として表示する
  const qText = s => esc(s).replace(/［[\s　]*］|（[\s　]*）|\[\s*\]|_{2,}|＿{2,}/g, '<span class="blank" role="img" aria-label="空欄"></span>');

  // code: 部屋ID16桁 + 鍵32桁（16進）
  async function connect({ code, token, topics, onMessage, onStatus }) {
    const room = code.slice(0, 16);
    // 鍵には、パスワードを知らないと取り出せない token も混ぜる（URLだけでは参加できない）
    const raw = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(code.slice(16) + token));
    const key = await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
    const base = PREFIX + room + '/';
    const enc = new TextEncoder(), last = new Map(), order = new Map();
    const status = () => onStatus(clients.some(c => c.connected));
    const send = (c, t, payload) => c.connected && c.publish(base + t, payload, { qos: 1, retain: true });
    const clients = BROKERS.map(url => {
      const c = mqtt.connect(url, { clientId: 'sq' + hex(8), connectTimeout: 10000, reconnectPeriod: 3000, keepalive: 30, resubscribe: false });
      c.on('connect', () => {
        c.subscribe(topics.map(t => base + t), { qos: 1 });
        for (const [t, p] of last) send(c, t, p);
        status();
      });
      c.on('close', status);
      c.on('error', () => {});
      c.on('message', async (t, p) => {
        if (!p.length) return;
        try {
          const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: p.slice(0, 12), additionalData: enc.encode(t) }, key, p.slice(12));
          onMessage(t.slice(base.length), JSON.parse(new TextDecoder().decode(plain)));
        } catch (e) { /* 鍵の合わない電文は捨てる */ }
      });
      return c;
    });
    return {
      async publish(t, obj) {
        const n = (order.get(t) || 0) + 1;
        order.set(t, n);
        const iv = crypto.getRandomValues(new Uint8Array(12));
        const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: enc.encode(base + t) }, key, enc.encode(JSON.stringify(obj))));
        if (order.get(t) !== n) return; // より新しい内容が後から来ている
        const out = new Uint8Array(12 + ct.length);
        out.set(iv); out.set(ct, 12);
        const buf = typeof mqtt.Buffer === 'function' ? mqtt.Buffer.from(out) : out;
        last.set(t, buf);
        for (const c of clients) send(c, t, buf);
      },
      // 中継サービスに残っている内容を消す
      clear(t) {
        order.set(t, (order.get(t) || 0) + 1);
        last.delete(t);
        for (const c of clients) if (c.connected) c.publish(base + t, '', { qos: 1, retain: true });
      },
    };
  }

  const climber = i => {
    const c = COLORS[i % COLORS.length], hair = ['#2b2118', '#5a3825', '#1b1b22', '#7a4a2a', '#3a2a3f'][i % 5];
    return `<svg viewBox="0 0 100 110" aria-hidden="true"><g fill="none" stroke-linecap="round" stroke-linejoin="round">
<path d="M43 78 33 90 38 103" stroke="#1c2541" stroke-width="11"/><path d="M57 78 68 84 64 96" stroke="#2c3860" stroke-width="11"/>
<path d="M39 52 24 40 27 20" stroke="${c}" stroke-width="10"/><path d="M61 52 76 36 73 10" stroke="${c}" stroke-width="10"/></g>
<path d="M32 105h11M59 98h11" stroke="#111" stroke-width="7" stroke-linecap="round"/><circle cx="27" cy="16" r="6" fill="#f3c9a5"/><circle cx="73" cy="6" r="6" fill="#f3c9a5"/>
<rect x="35" y="46" width="30" height="38" rx="12" fill="${c}"/><path d="M43 47h14l-7 10Z" fill="#fff"/><path d="M48 51h4l2 15-4 5-4-5Z" fill="#c64a30"/>
<circle cx="50" cy="31" r="17" fill="#f6d0ae"/><path d="M32 32C29 10 44 7 52 9c12 1 18 10 16 23-3-3-5-7-6-10-8 3-18 3-24 0-1 4-3 7-6 10Z" fill="${hair}"/>
<circle cx="44" cy="33" r="2.2" fill="#1c2541"/><circle cx="57" cy="33" r="2.2" fill="#1c2541"/><path d="M45 40q5 5 10 0" fill="none" stroke="#8a3b22" stroke-width="2.2" stroke-linecap="round"/></svg>`;
  };

  // パスワードの入力欄を出し、合っていれば暗号化された中身を返す。合うまで先へ進めない
  function unlock(kind) {
    const v = window.QUIZ_VAULT[kind], K = 'stella-quiz-pass-' + kind, bytes = x => Uint8Array.from(atob(x), c => c.charCodeAt(0));
    const open = async pass => {
      const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(pass), 'PBKDF2', false, ['deriveKey']);
      const key = await crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt: bytes(v.s), iterations: 600000 }, base, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
      return JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes(v.i) }, key, bytes(v.c))));
    };
    const form = document.getElementById('gate'), err = document.getElementById('gateerr'), input = document.getElementById('pass');
    const done = d => { form.hidden = true; document.getElementById('app').hidden = false; return d; };
    let saved = null;
    try { saved = localStorage.getItem(K); } catch (e) { /* 覚えられないときは毎回入力する */ }
    return (saved ? open(saved) : Promise.reject()).then(done, () => new Promise(ok => {
      form.hidden = false; input.focus();
      form.addEventListener('submit', async e => {
        e.preventDefault();
        const pass = input.value.normalize('NFKC').trim().toLowerCase();
        err.textContent = '確認しています…';
        try {
          const d = await open(pass);
          try { localStorage.setItem(K, pass); } catch (x) { /* 覚えられなくても続ける */ }
          ok(done(d));
        } catch (x) { err.textContent = 'パスワードが違います。'; input.select(); }
      });
    }));
  }
  const same = (a, b) => !!a && !!b && a.length === b.length && a.every(x => b.includes(x));
  return { connect, unlock, same, hex, esc, qText, climber, COLORS, START_SENIOR: 0, START_JUNIOR: 5 };
})();

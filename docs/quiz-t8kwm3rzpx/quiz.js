/* 研修クイズの共通部品: 画面どうしの通信と、走者の絵。
   通信は公開の MQTT 中継サービスを通る。中身は参加URLの # 以降にある鍵で暗号化するので、
   中継側から名前・問題・回答は読めない（# 以降はサーバーへ送られない）。
   1つが止まっても続けられるように、複数の中継へ同時に流す。 */
const Quiz = (() => {
  const BROKERS = ['wss://broker.emqx.io:8084/mqtt', 'wss://broker.hivemq.com:8884/mqtt', 'wss://test.mosquitto.org:8081/mqtt'];
  const PREFIX = 'stella-quiz/';
  const COLORS = ['#2f6fed', '#ffd23f', '#1fa37a', '#8a4fd3', '#ff8fb1', '#16b5c9', '#f4f1ea', '#ff9f1c', '#3b3f58', '#a3d944'];
  const hex = n => [...crypto.getRandomValues(new Uint8Array(n))].map(b => b.toString(16).padStart(2, '0')).join('');
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
  // 問題文の［　］や（　）、＿＿ を空欄の枠として表示する
  const qText = s => esc(s).replace(/［[\s　]*］|（[\s　]*）|\[\s*\]|_{2,}|＿{2,}/g, '<span class="blank" role="img" aria-label="空欄"></span>');

  // code: 部屋ID16桁 + 鍵32桁（16進）
  async function connect({ code, topics, onMessage, onStatus }) {
    const room = code.slice(0, 16);
    const raw = Uint8Array.from(code.slice(16).match(/../g), h => parseInt(h, 16));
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

  const runner = i => {
    const c = COLORS[i % COLORS.length], hair = ['#2b2118', '#5a3825', '#1b1b22', '#7a4a2a', '#3a2a3f'][i % 5];
    return `<svg viewBox="0 0 100 100" aria-hidden="true"><ellipse cx="50" cy="96" rx="27" ry="4" fill="#0003"/>
<g fill="none" stroke-linecap="round" stroke-linejoin="round"><path d="M46 66 32 78 17 76" stroke="#1c2541" stroke-width="10"/><path d="M40 44 26 54 20 44" stroke="${c}" stroke-width="8"/><path d="M52 66 67 74 63 91" stroke="#2c3860" stroke-width="10"/></g>
<path d="M14 69v11M65 93h9" stroke="#111" stroke-width="7" stroke-linecap="round"/>
<rect x="36" y="36" width="25" height="34" rx="11" fill="${c}" transform="rotate(9 48 53)"/><path d="M52 38 60 38 57 52Z" fill="#fff"/><path d="M56 40l3 0-1 11Z" fill="#c64a30"/>
<path d="M50 45 63 57 75 50" fill="none" stroke="#0002" stroke-width="10" stroke-linecap="round"/><path d="M50 45 63 57 75 50" fill="none" stroke="${c}" stroke-width="8" stroke-linecap="round"/>
<rect x="70" y="51" width="21" height="15" rx="3" fill="#7a4a2a"/><path d="M76 51v-4h9v4M70 57h21" fill="none" stroke="#4d2c17" stroke-width="2.5"/><circle cx="76" cy="50" r="4.5" fill="#f3c9a5"/>
<circle cx="57" cy="22" r="15" fill="#f6d0ae"/><path d="M41 25C38 8 52 2 62 6c8 2 11 8 10 12-9 0-17-1-21-5 0 6-3 9-5 14Z" fill="${hair}"/>
<circle cx="64" cy="22" r="2" fill="#1c2541"/><path d="M61 29q4 3 7-1" fill="none" stroke="#8a3b22" stroke-width="2" stroke-linecap="round"/></svg>`;
  };
  return { connect, hex, esc, qText, runner, COLORS, START: -5 };
})();

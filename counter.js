// Visitor counter: people online now, visits today, visits all time.
// Visit totals: abacus.jasoncameron.dev. Online now: heartbeats over a public MQTT broker.
// Only a random id made for each page load is sent. If a service is down, its number shows as "-".
(() => {
  const live = location.hostname === 'nuffyofc.github.io';
  const space = live ? 'rustlegacymaponline' : 'rustlegacymaponline-test';

  // The numbers stay hidden behind an eye icon until it is clicked or V is pressed.
  const box = document.createElement('button');
  box.id = 'visitors'; box.type = 'button';
  box.setAttribute('aria-label', 'Visitors'); box.setAttribute('aria-expanded', 'false');
  box.style.cssText = 'position:fixed;top:12px;left:12px;z-index:50;display:flex;gap:10px;align-items:flex-start;' +
    'padding:8px 10px;border:0;background:rgba(0,0,0,.5);color:#fff;font:12px/1.6 monospace;text-align:left;' +
    'white-space:pre;cursor:pointer;touch-action:manipulation;-webkit-tap-highlight-color:transparent';
  box.innerHTML = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">' +
    '<path d="M1.5 12S5.5 5 12 5s10.5 7 10.5 7-4 7-10.5 7S1.5 12 1.5 12z"/><circle cx="12" cy="12" r="3"/></svg><span hidden></span>';
  const text = box.lastChild;
  const toggle = () => {
    text.hidden = !text.hidden;
    box.setAttribute('aria-expanded', String(!text.hidden));
    document.body.classList.toggle('visitors-open', !text.hidden);
  };
  box.addEventListener('click', () => { toggle(); box.blur(); });      // blur, so Space still jumps
  addEventListener('keydown', e => { if (e.code === 'KeyV' && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey) toggle(); });
  const show = { online: '-', today: '-', total: '-' };
  const draw = () => {
    text.textContent = `${show.online} online now\n${show.today} visits today\n${show.total} visits all time`;
  };
  draw();
  document.body.append(box);

  // Follow the game's own H key, which hides its panels.
  addEventListener('keydown', e => {
    if (e.code !== 'KeyH') return;
    setTimeout(() => {
      const panel = document.getElementById('hour');
      if (!panel || !panel.checkVisibility) return;
      box.hidden = !panel.checkVisibility({ visibilityProperty: true, opacityProperty: true });
    }, 100);
  });

  // ---- Visit totals: one visit per browser tab, so reloading does not add more.
  let counted = false;
  try { counted = sessionStorage.getItem('counted') === '1'; } catch {}
  const day = 'day-' + new Date().toISOString().slice(0, 10);
  const count = async (key, field) => {
    const url = verb => `https://abacus.jasoncameron.dev/${verb}/${space}/${key}`;
    try {
      let r = await fetch(url(counted ? 'get' : 'hit'));
      if (counted && r.status === 404) r = await fetch(url('hit'));
      const { value } = await r.json();
      if (Number.isFinite(value)) { show[field] = value.toLocaleString('en-US'); draw(); return true; }
    } catch {}
    return false;
  };
  Promise.all([count(day, 'today'), count('visits', 'total')]).then(ok => {
    if (ok.some(Boolean)) try { sessionStorage.setItem('counted', '1'); } catch {}
  });

  // ---- Online now: a very small MQTT 3.1.1 client.
  const brokers = ['wss://broker.emqx.io:8084/mqtt', 'wss://broker.hivemq.com:8884/mqtt'];
  const topic = space + '/presence/v1';
  const me = Array.from(crypto.getRandomValues(new Uint8Array(8)), b => b.toString(16).padStart(2, '0')).join('');
  const BEAT = 20000, EXPIRE = 90000;
  const seen = new Map();
  const enc = new TextEncoder(), dec = new TextDecoder();
  const str = s => { const b = enc.encode(s); return [b.length >> 8, b.length & 255, ...b]; };
  const packet = (type, body) => {
    const len = []; let n = body.length;
    do { let b = n % 128; n = Math.floor(n / 128); if (n) b |= 128; len.push(b); } while (n);
    return new Uint8Array([type, ...len, ...body]);
  };
  let ws, ready = false, tries = 0, lastReply = 0;
  const say = kind => {
    if (ready && ws.readyState === 1) ws.send(packet(0x30, [...str(topic), ...enc.encode(kind + me)]));
  };
  const tally = () => {
    const now = Date.now();
    for (const [id, t] of seen) if (now - t > EXPIRE) seen.delete(id);
    show.online = ready ? (seen.size + 1).toLocaleString('en-US') : '-';
    draw();
  };
  // "?" = just arrived, "+" = still here, "-" = left
  const hear = text => {
    const m = /^([?+-])([0-9a-f]{16})$/.exec(text);
    if (!m || m[2] === me) return;
    if (m[1] === '-') seen.delete(m[2]);
    else if (seen.size < 5000) seen.set(m[2], Date.now());
    if (m[1] === '?' && Date.now() - lastReply > 3000) {
      lastReply = Date.now();
      setTimeout(() => say('+'), Math.random() * 1500);
    }
    tally();
  };
  const connect = () => {
    let buf = new Uint8Array(0);
    const sock = ws = new WebSocket(brokers[tries % brokers.length], 'mqtt');
    sock.binaryType = 'arraybuffer';
    const giveUp = setTimeout(() => { if (!ready) sock.close(); }, 10000);
    sock.onopen = () => sock.send(packet(0x10, [
      ...str('MQTT'), 4, 0x06, 0, 60,            // clean session, with a "left" message if we drop
      ...str('rl' + me), ...str(topic), ...str('-' + me)]));
    sock.onmessage = e => {
      const add = new Uint8Array(e.data), all = new Uint8Array(buf.length + add.length);
      all.set(buf); all.set(add, buf.length); buf = all;
      for (;;) {
        let len = 0, mul = 1, i = 1, b;
        do { if (i >= buf.length || i > 4) return; b = buf[i++]; len += (b & 127) * mul; mul *= 128; } while (b & 128);
        if (buf.length < i + len) return;
        const type = buf[0] >> 4, body = buf.slice(i, i + len);
        buf = buf.slice(i + len);
        if (type === 2 && body[1] === 0) sock.send(packet(0x82, [0, 1, ...str(topic), 0]));
        else if (type === 9) { ready = true; say('?'); tally(); }
        else if (type === 3) hear(dec.decode(body.slice(2 + (body[0] << 8 | body[1]))));
      }
    };
    sock.onclose = () => {
      clearTimeout(giveUp);
      if (ready) tries = 0; else tries++;
      ready = false; seen.clear(); tally();
      setTimeout(connect, Math.min(60000, 3000 * 2 ** Math.min(tries, 5)));
    };
  };
  connect();
  setInterval(() => { say('+'); if (ready) ws.send(packet(0xC0, [])); tally(); }, BEAT);
  addEventListener('pagehide', () => say('-'));
  addEventListener('pageshow', e => { if (e.persisted) say('?'); });
})();

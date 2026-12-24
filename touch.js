// Touch controls for phones and tablets. Loaded by main.js only when the main pointer is a finger.
// Left side: thumbstick to move (push to the edge to run). Right side: drag to look around.
const LOOK = 0.0045, REACH = 55, RUN_AT = 0.95;

export function startTouch(game) {
  const { camera, renderer, keys, stick } = game;
  document.body.classList.add('touch');
  renderer.domElement.requestPointerLock = undefined;      // no mouse to lock

  document.head.append(Object.assign(document.createElement('style'), { textContent: `
    body.touch{touch-action:none;user-select:none;-webkit-user-select:none;-webkit-touch-callout:none;overscroll-behavior:none}
    #pad{position:fixed;inset:0;z-index:1;touch-action:none}
    .menu #pad{display:none}
    #pad button{position:absolute;width:64px;height:64px;padding:0;border-radius:50%;border:1px solid #fff8;background:#0007;color:#fff;font:13px/1 Consolas,monospace;touch-action:none;-webkit-tap-highlight-color:transparent}
    #pad button.on{background:#f0b35a;color:#111}
    #pad .menuBtn{top:12px;right:12px;width:52px;height:52px;font-size:22px}
    #pad .a{right:20px;bottom:28px;width:76px;height:76px}
    #pad .b{right:108px;bottom:28px}
    #pad .c{right:26px;bottom:116px}
    #ring,#knob{position:absolute;border-radius:50%;pointer-events:none;transform:translate(-50%,-50%)}
    #ring{width:${REACH * 2}px;height:${REACH * 2}px;border:2px solid #fff6;background:#0004;left:86px;top:calc(100% - 92px)}
    #knob{width:50px;height:50px;background:#fff8;left:50%;top:50%}
    #ring.run{border-color:#f0b35a}
    #pad .hideBtn{top:76px;right:12px;width:52px;height:52px;font-size:12px}
    .bare #pad>*{opacity:0;pointer-events:none}
    .bare #hud,.bare #visitors{display:none!important}
    #tip{position:fixed;left:50%;top:40%;transform:translateX(-50%);z-index:2;padding:8px 14px;background:#000a;font-size:14px;pointer-events:none;white-space:nowrap}
    .touch.visitors-open #hud{top:84px}
    .touch #hud{left:12px;top:58px;box-sizing:border-box;max-width:calc(100vw - 100px);bottom:auto;height:1.5em;padding:2px 12px;overflow:hidden;font-size:11px}
    .touch:not(.menu) #panel{display:none}
    .touch #panel{top:auto;left:12px;right:12px;bottom:12px}
    .touch #hour{flex:1;min-width:0;width:auto;height:32px}
    .touch #volume{height:32px}
    .touch #panel button{min-height:36px}
    @media (max-height:500px){
      .touch #menu{align-content:start;gap:8px;padding-top:14px}
      .touch #menu h1{font-size:26px}
      .touch #menu button{padding:8px 16px;width:240px}
      .touch #message:empty{display:none}
    }` }));

  const pad = document.createElement('div');
  pad.id = 'pad';
  pad.innerHTML = '<div id="ring"><div id="knob"></div></div>';
  document.body.append(pad);
  const ring = pad.firstChild, knob = ring.firstChild;
  const press = code => dispatchEvent(new KeyboardEvent('keydown', { code }));
  const release = code => dispatchEvent(new KeyboardEvent('keyup', { code }));

  // ---- buttons
  const button = (cls, label, down, up) => {
    const b = Object.assign(document.createElement('button'), { className: cls, textContent: label, type: 'button' });
    const end = () => { if (b.classList.contains('on')) { b.classList.remove('on'); up?.(); } };
    b.addEventListener('pointerdown', e => { e.stopPropagation(); b.classList.add('on'); down?.(); });
    for (const t of ['pointerup', 'pointercancel']) b.addEventListener(t, end);
    pad.append(b);
    return b;
  };
  const menuBtn = button('menuBtn', '☰', null, () => game.pause());
  menuBtn.setAttribute('aria-label', 'Menu');
  // Hide everything for clean screenshots. Moving and looking still work; a double-tap brings it all back.
  const tip = Object.assign(document.createElement('div'), { id: 'tip', textContent: 'Double-tap to show buttons', hidden: true });
  document.body.append(tip);
  let tipTimer = 0;
  const bare = on => {
    document.body.classList.toggle('bare', on);
    clearTimeout(tipTimer); tip.hidden = !on;
    if (on) tipTimer = setTimeout(() => { tip.hidden = true; }, 2000);
  };
  button('hideBtn', 'Hide', null, () => bare(true));
  const up = button('a', 'Jump', () => press('Space'), () => release('Space'));
  const down = button('b', 'Down', () => press('KeyC'), () => release('KeyC'));
  const swap = button('c', 'Fly', null, () => { press('KeyF'); release('KeyF'); sync(); });
  let place = 0;
  const go = button('c', 'Next place', null, () => { place = place % 6 + 1; press('Digit' + place); release('Digit' + place); });
  go.style.whiteSpace = 'normal';
  const sync = () => {
    const { mode, walking } = game.state();
    up.textContent = walking ? 'Jump' : 'Up';
    down.hidden = walking;
    swap.hidden = mode !== 'explore'; swap.textContent = walking ? 'Fly' : 'Walk';
    go.hidden = mode === 'explore';
  };

  // ---- thumbstick and looking around
  let move = null, look = null, tapped = { t: 0, x: 0, y: 0 };
  const rest = () => {
    move = null; stick.x = stick.y = 0; keys.delete('ShiftLeft');
    ring.classList.remove('run'); ring.style.left = ring.style.top = knob.style.left = knob.style.top = '';
  };
  const reset = () => { rest(); look = null; for (const b of pad.querySelectorAll('.on')) b.classList.remove('on'); };
  pad.addEventListener('pointerdown', e => {
    e.preventDefault();
    if (document.body.classList.contains('bare')) {
      if (e.timeStamp - tapped.t < 350 && Math.hypot(e.clientX - tapped.x, e.clientY - tapped.y) < 50) bare(false);
      tapped = { t: e.timeStamp, x: e.clientX, y: e.clientY };
    }
    try { pad.setPointerCapture(e.pointerId); } catch { /* still works without capture */ }
    if (e.clientX < innerWidth * 0.45 && !move) {
      move = { id: e.pointerId, x: e.clientX, y: e.clientY };
      ring.style.left = e.clientX + 'px'; ring.style.top = e.clientY + 'px';
    } else if (!look) look = { id: e.pointerId, x: e.clientX, y: e.clientY };
  });
  pad.addEventListener('pointermove', e => {
    if (move?.id === e.pointerId) {
      let x = (e.clientX - move.x) / REACH, y = (e.clientY - move.y) / REACH;
      const d = Math.hypot(x, y), run = d >= RUN_AT;
      if (d > 1) { x /= d; y /= d; }
      stick.x = d < 0.15 ? 0 : x; stick.y = d < 0.15 ? 0 : -y;
      if (run) keys.add('ShiftLeft'); else keys.delete('ShiftLeft');
      ring.classList.toggle('run', run);
      knob.style.left = 50 + x * 50 + '%'; knob.style.top = 50 + y * 50 + '%';
    } else if (look?.id === e.pointerId) {
      camera.rotation.y -= (e.clientX - look.x) * LOOK;
      camera.rotation.x = Math.max(-1.55, Math.min(1.55, camera.rotation.x - (e.clientY - look.y) * LOOK));
      look.x = e.clientX; look.y = e.clientY;
    }
  });
  const lift = e => { if (move?.id === e.pointerId) rest(); else if (look?.id === e.pointerId) look = null; };
  pad.addEventListener('pointerup', lift); pad.addEventListener('pointercancel', lift);
  addEventListener('blur', reset);
  document.addEventListener('contextmenu', e => e.preventDefault());

  // the menu opening or closing: let go of everything and show the right buttons
  let inMenu = document.body.classList.contains('menu');
  new MutationObserver(() => {
    const now = document.body.classList.contains('menu');
    if (now !== inMenu) { inMenu = now; reset(); sync(); if (now) bare(false); }
  }).observe(document.body, { attributes: true, attributeFilter: ['class'] });
  sync();

  // ---- if the phone struggles, lower the resolution in steps until it keeps up
  let frames = 0, since = performance.now(), slow = 0;
  const watch = now => {
    requestAnimationFrame(watch); frames++;
    if (now - since < 2000) return;
    const fps = frames * 1000 / (now - since); frames = 0; since = now;
    slow = game.state().playing && !document.hidden && fps < 27 ? slow + 1 : 0;
    const ratio = renderer.getPixelRatio();
    if (slow >= 2 && ratio > 0.6) { renderer.setPixelRatio(Math.max(0.6, ratio * 0.8)); slow = 0; }
  };
  requestAnimationFrame(watch);
}

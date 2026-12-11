// Phone controller: joins the game, shows turn UI and turns phone motion into shots.
(() => {
  const $ = (id) => document.getElementById(id);
  const { t } = I18N;
  const store = {
    get: (k, d) => { try { return JSON.parse(localStorage.getItem('golf_' + k)) ?? d; } catch { return d; } },
    set: (k, v) => { try { localStorage.setItem('golf_' + k, JSON.stringify(v)); } catch {} },
  };

  let ws = null, me = null, joined = false, state = null, replaced = false, lastMusic = null, info = null;
  let mode = store.get('mode', 'motion');        // 'motion' | 'touch'
  let sens = store.get('sens', 1);
  let motionAvailable = false;
  let wakeLock = null;
  let reconnectT = null, hiddenAt = 0;
  // Room number: from the QR code link (?room=) when playing together, typed in for online games.
  const cleanRoom = (s) => String(s || '').replace(/[^0-9a-z]/gi, '').slice(0, 8).toUpperCase();
  let room = cleanRoom(new URLSearchParams(location.search).get('room'));

  // ------------------------------------------------------------------ net
  function connect() {
    clearTimeout(reconnectT);
    if (ws) {   // drop the old socket quietly (it may be a dead one left over from the background)
      ws.onopen = ws.onmessage = ws.onclose = null;
      try { ws.close(); } catch {}
    }
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    const sock = ws = new WebSocket(`${proto}://${location.host}/ws?role=controller&room=${room}`);
    ws.onopen = () => {
      $('conn').textContent = '';
      ws.send(JSON.stringify({ type: 'join', name: store.get('name', ''), word: t('Player'), token: store.get('token_' + room, null) }));
    };
    ws.onmessage = (ev) => onMsg(JSON.parse(ev.data));
    ws.onclose = () => {
      if (sock !== ws) return;
      if (replaced) { $('conn').textContent = t('disconnected'); return; }
      $('conn').textContent = t('reconnecting…');
      reconnectT = setTimeout(connect, 1500);
    };
  }
  // Messages from the screen arrive over the direct link when it's up, else over the WebSocket.
  function onMsg(m) {
      if (m.type === 'rtc') { link.handleSignal(m.data); return; }
      if (m.type === 'welcome') {
        checkBuild(m.build);
        me = m; store.set('token_' + room, m.token);
        link.start();
        document.documentElement.style.setProperty('--pc', m.color);
        $('pname').textContent = m.name;
        if (!state) showInfo(m.display ? 'Connected!' : 'Waiting for the display…',
          m.display ? 'Waiting for the game to start' : 'Open the display page on the big screen');
      } else if (m.type === 'noroom') {
        if (me) { $('conn').textContent = t('reconnecting…'); return; }   // was in this room: the server restarted, keep retrying
        toJoin(true);                                      // wrong room number
      } else if (m.type === 'closed') {
        store.set('token_' + room, null);
        toJoin();
      } else if (m.type === 'replaced') {
        replaced = true; link.stop();
        showInfo('Opened elsewhere', 'This controller was opened in another tab. Reload this page to use it here.');
      } else if (m.type === 'full') {
        showInfo('Game is full', t('Only {n} players can play at once.', { n: m.max }));
      } else if (m.type === 'struck') {                    // lightning hit you: impossible to miss
        buzz([300, 80, 300, 80, 700]);
        const lava = m.why === 'volcano';                 // or the volcano blew
        $('struckT').textContent = t(lava ? 'The volcano erupted!' : 'You were struck by lightning!'); $('struckS').textContent = t('+1 penalty stroke');
        const el = $('struck'); el.classList.remove('on'); el.classList.toggle('lava', lava); void el.offsetWidth; el.classList.add('on');
        clearTimeout(struckT); struckT = setTimeout(() => el.classList.remove('on'), 2700);
      } else if (m.type === 'state') {
        state = m; render(); reloadIfStale();
      } else if (m.type === 'music') {
        lastMusic = m; renderMusic(m);
      }
  }
  /** Back to the join screen, quietly. Outside a game the room box is always empty (and a reload doesn't
   *  refill it): the next room is typed or scanned afresh. bad: the number didn't match a room (the box shakes). */
  function toJoin(bad = false) {
    room = ''; history.replaceState(null, '', '/play');
    replaced = true; joined = false; me = null; state = null;
    link.stop(); clearTimeout(reconnectT);
    if (ws) { ws.onclose = null; try { ws.close(); } catch {} ws = null; }
    $('settings').classList.remove('on');
    $('sGame').classList.remove('on'); $('sJoin').classList.add('on');
    askRoom(true); $('roomIn').value = '';
    const box = $('roomIn');
    box.classList.remove('bad');
    if (bad) { void box.offsetWidth; box.classList.add('bad'); buzz([40, 40, 40]); }
  }
  // A deploy while this page stays open: reload into the new version at a quiet moment (not during your own
  // turn), and join straight back - same room, same player - without a tap.
  let build = null, staleBuild = false;
  function checkBuild(b) {
    if (!b) return;
    if (build == null) build = b;
    else if (b !== build) staleBuild = true;
  }
  function reloadIfStale() {
    if (!staleBuild || state?.phase === 'turn' || swing.armed || $('dlg')?.classList.contains('on')) return;
    try { sessionStorage.setItem('golf_autojoin', room); } catch {}
    replaced = true; link.stop(); location.reload();
  }
  const wsSend = (msg) => { if (ws && ws.readyState === 1) ws.send(JSON.stringify(msg)); };
  // Direct phone -> screen link (WebRTC): swings skip the server. Falls back to the WebSocket.
  const link = RTCLink.peer({ sendSignal: (data) => wsSend({ type: 'rtc', data }), onMessage: onMsg });
  const send = (msg, quick = false) => { if (!link.send(msg, quick)) wsSend(msg); };

  // ------------------------------------------------------------------ join
  $('nameIn').value = /^(player|玩家)$/i.test(store.get('name', '')) ? '' : store.get('name', '');
  /** The join screen asks for a room number (typed or scanned), or shows the one from the QR link. */
  function askRoom(on) {
    $('sJoin').classList.toggle('askRoom', on);
    $('roomShow').textContent = room;
  }
  askRoom(!room);
  $('roomIn').value = '';
  try { localStorage.removeItem('golf_room'); } catch {}   // older versions remembered the last room
  $('roomChange').onclick = () => { askRoom(true); $('roomIn').focus(); };
  $('roomIn').addEventListener('input', () => $('roomIn').classList.remove('bad'));
  for (const id of ['roomIn', 'nameIn']) $(id).addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); $('joinBtn').click(); } });
  if (!window.isSecureContext) $('secureWarn').style.display = 'block';

  /** iOS only grants the motion sensors from a tap: asked when joining, or already when scanning. */
  async function askMotion() {
    try {
      if (typeof DeviceMotionEvent !== 'undefined' && typeof DeviceMotionEvent.requestPermission === 'function') {
        await DeviceMotionEvent.requestPermission();
      }
      if (typeof DeviceOrientationEvent !== 'undefined' && typeof DeviceOrientationEvent.requestPermission === 'function') {
        await DeviceOrientationEvent.requestPermission();
      }
    } catch (e) { /* denied, or not from a tap -> touch mode */ }
  }

  // ---- scan the big screen's QR code with the camera and join that room straight away.
  // The scan button's tap asks for the motion sensors first (iOS), so joining needs no second tap.
  // Chrome/Android decode natively; others load jsQR.
  let scanStream = null, scanTimer = 0;
  if (!navigator.mediaDevices?.getUserMedia || !window.isSecureContext) $('scanBtn').hidden = true;
  function roomFromText(s) {
    try {
      const u = new URL(s);
      return u.origin === location.origin ? cleanRoom(u.searchParams.get('room')) : '';
    } catch {}
    return /^\s*[0-9a-z]{3,8}\s*$/i.test(s) ? cleanRoom(s) : '';
  }
  function stopScan() {
    clearTimeout(scanTimer);
    scanStream?.getTracks().forEach((tr) => tr.stop()); scanStream = null;
    $('scanVideo').srcObject = null;
    $('scanner').classList.remove('on');
  }
  const loadScript = (src) => new Promise((ok, fail) => {
    const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = fail; document.head.appendChild(s);
  });
  async function qrReader(video) {
    if ('BarcodeDetector' in window && (await BarcodeDetector.getSupportedFormats?.().catch(() => []) ?? []).includes('qr_code')) {
      const bd = new BarcodeDetector({ formats: ['qr_code'] });
      return async () => (await bd.detect(video))[0]?.rawValue;
    }
    if (!window.jsQR) await loadScript('/static/vendor/jsQR.js');
    const c = document.createElement('canvas'), x = c.getContext('2d', { willReadFrequently: true });
    return async () => {
      const w = video.videoWidth, h = video.videoHeight;
      if (!w) return null;
      const k = Math.min(1, 640 / Math.max(w, h));            // small frames decode fast enough
      c.width = Math.round(w * k); c.height = Math.round(h * k);
      x.drawImage(video, 0, 0, c.width, c.height);
      return jsQR(x.getImageData(0, 0, c.width, c.height).data, c.width, c.height, { inversionAttempts: 'dontInvert' })?.data;
    };
  }
  $('scanBtn').onclick = async () => {
    await askMotion();
    $('scanNote').textContent = t('Point the camera at the QR code on the big screen');
    $('scanner').classList.add('on');
    const video = $('scanVideo');
    let read;
    try {
      scanStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
      if (!$('scanner').classList.contains('on')) { stopScan(); return; }   // cancelled while asking
      video.srcObject = scanStream; await video.play().catch(() => {});
    } catch { $('scanNote').textContent = t('Could not open the camera. Allow camera access, or type the room number.'); return; }
    try { read = await qrReader(video); } catch { stopScan(); $('scanner').classList.add('on'); $('scanNote').textContent = t('Could not load the scanner. Type the room number instead.'); return; }
    const tick = async () => {
      if (!scanStream) return;
      let text = null;
      try { text = await read(); } catch {}
      const r = text ? roomFromText(text) : '';
      if (!r) { scanTimer = setTimeout(tick, 150); return; }
      stopScan();
      $('roomIn').value = r;
      buzz(30);
      $('joinBtn').click();                                  // straight into the room
    };
    tick();
  };
  $('scanCancel').onclick = stopScan;
  document.addEventListener('visibilitychange', () => { if (document.hidden && scanStream) stopScan(); });

  $('joinBtn').onclick = async () => {
    if ($('sJoin').classList.contains('askRoom')) {
      room = cleanRoom($('roomIn').value);
      if (!room) { $('roomIn').focus(); return; }
      history.replaceState(null, '', `/play?room=${room}`);   // a reload stays in this room
    }
    replaced = false;
    const name = $('nameIn').value.trim().slice(0, 12);   // left empty, the server numbers it: 玩家1, 玩家2…
    store.set('name', name);
    await askMotion();
    requestWakeLock();
    $('sJoin').classList.remove('on');
    $('sGame').classList.add('on');
    $('pname').textContent = name || t('Player');
    joined = true;
    showInfo('Connecting…', '');
    connect();
    probing = true; updateSensors();
    setTimeout(() => { probing = false; updateSensors(); if (!motionAvailable) { mode = 'touch'; updateModeUI(); } }, 2000);
  };

  async function requestWakeLock() {
    try { wakeLock = await navigator.wakeLock?.request('screen'); } catch {}
  }
  // Switching apps: the phone may kill the socket in the background. Reconnect right away on return
  // (the display keeps your turn for a while), and replace a socket that may have died silently.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') { hiddenAt = Date.now(); return; }
    if (!joined || replaced) return;
    requestWakeLock();
    if (!ws || ws.readyState !== 1 || Date.now() - hiddenAt > 3000) { $('conn').textContent = t('reconnecting…'); link.stop(); connect(); }
  });
  addEventListener('pageshow', (e) => { if (e.persisted && joined && !replaced) connect(); });
  addEventListener('online', () => { if (joined && !replaced && (!ws || ws.readyState !== 1)) connect(); });

  // ------------------------------------------------------------------ UI
  function showPanel(id) {
    for (const p of ['pInfo', 'pTurn']) $(p).classList.toggle('on', p === id);
  }
  function showInfo(title, text) {
    info = [title, text];
    showPanel('pInfo');
    $('infoTitle').textContent = t(title);
    $('infoText').textContent = t(text || '');
    $('hostBtn').style.display = 'none';
    $('scoreBox').innerHTML = '';
  }

  function renderScores(scores) {
    const box = $('scoreBox');
    box.innerHTML = '';
    if (!scores || !scores.length) return;
    const t = document.createElement('table');
    t.innerHTML = `<tr><th>${I18N.t('Player')}</th><th>${I18N.t('Strokes')}</th><th>${I18N.t('±Par')}</th></tr>`;
    for (const s of scores) {
      const tr = document.createElement('tr');
      const n = document.createElement('td'); n.textContent = s.name; n.style.color = s.color;
      const a = document.createElement('td'); a.textContent = s.total;
      const b = document.createElement('td'); b.textContent = s.toPar > 0 ? '+' + s.toPar : s.toPar === 0 ? 'E' : s.toPar;
      tr.append(n, a, b); t.append(tr);
    }
    box.append(t);
  }

  let pick = null;   // the choice tapped last, until the display confirms it
  const buzz = (p) => { try { navigator.vibrate?.(p); } catch {} };
  let struckT = 0;
  let buzzedTurn = 0;
  function render() {
    const s = state;
    if (!s) return;
    updateSensors();
    if (s.phase === 'turn') {
      const newTurn = s.turnId !== buzzedTurn;
      if (newTurn) { buzzedTurn = s.turnId; buzz([60, 80, 60]); showMap(false); }   // your turn
      showPanel('pTurn');
      // a state still answering an earlier club tap must not flash that club back
      if (clubPend && (s.turnId !== clubPend.turnId || s.ci === clubPend.ci || performance.now() - clubPend.t > 2000)) clubPend = null;
      if (clubPend && s.clubs) { s.ci = clubPend.ci; s.club = s.clubs[s.ci]; }
      showClub();
      $('drillRow').classList.toggle('on', !!s.drill);   // the practice range: switch drills right here
      for (const b of $('drillRow').querySelectorAll('[data-d]')) { b.classList.toggle('sel', b.dataset.d === s.drill); b.textContent = t(b.dataset.d === 'range' ? 'Range' : 'Putting'); }
      // a state still answering earlier taps must not set the settings back
      if (psLocal && performance.now() - psT < 1500 && s.pset) Object.assign(s.pset, psLocal); else psLocal = null;
      renderPrac();
      $('clubPrev').disabled = $('clubNext').disabled = false;
      if (newTurn || !swing.armed) resetSwing();   // an echo landing mid-swing must not drop the swing
      updateModeUI();
      gripState = ''; $('grip').textContent = mode === 'motion' ? '' : t('Touch mode');
      return;
    }
    showPanel('pInfo');
    $('infoTitle').textContent = t(s.title || '');
    $('infoText').textContent = t(s.text || '');
    renderScores(s.scores);
    const cb = $('choiceBox'), top = cb.scrollTop; cb.innerHTML = '';
    // a state still answering an earlier tap must not flash the old pick back
    // (each kind of choice - course, weather - is its own group: a pick only changes its own group)
    if (pick && (performance.now() - pick.t > 2000 || (s.choices || []).some(c => c.on && c.type === pick.type && c.value === pick.value))) pick = null;
    for (const c of s.choices || []) {
      const on = pick && c.type === pick.type ? c.value === pick.value : c.on;
      if (c.head) { const h = document.createElement('div'); h.className = 'head'; h.textContent = t(c.head); cb.append(h); }
      const b = document.createElement('button'); b.className = on ? 'sel' : ''; b.dataset.type = c.type;
      if (c.type !== 'course') b.classList.add('tile');   // weather and ball: small tiles, the chosen one's note below
      b.textContent = (on ? '✓ ' : '') + t(c.label);
      const sm = document.createElement('small'); sm.textContent = t(c.sub || ''); b.append(sm);
      b.onclick = () => {   // show the pick at once; the display's state echo confirms it a moment later
        if (b.classList.contains('sel')) return;
        for (const o of cb.children) if (o.classList.contains('sel') && o.dataset.type === c.type) { o.classList.remove('sel'); o.firstChild.textContent = o.firstChild.textContent.replace(/^✓ /, ''); }
        b.classList.add('sel'); b.firstChild.textContent = '✓ ' + b.firstChild.textContent;
        pick = { type: c.type, value: c.value, t: performance.now() };
        buzz(8); send({ type: c.type, value: c.value });
      };
      cb.append(b);
    }
    for (const type of ['ball', 'weather']) {   // the chosen tile's note, under its group
      const sel = (s.choices || []).find(c => c.type === type && (pick?.type === type ? c.value === pick.value : c.on));
      const last = [...cb.querySelectorAll(`button[data-type=${type}]`)].at(-1);
      if (!sel || !last) continue;
      const n = document.createElement('div'); n.className = 'wnote';
      n.textContent = t(sel.sub || '') + (sel.extra ? ' ' + t(sel.extra) : '');
      last.after(n);
    }
    cb.scrollTop = top;   // rebuilt on every state: keep the list where the player had scrolled it
    const hb = $('hostBtn');
    hb.classList.remove('sent');
    if (s.hostAction) {
      hb.style.display = 'block'; hb.textContent = t(s.hostAction.label);
      hb.onclick = () => {   // dims at once and ignores a double tap; the screen's answer replaces it
        if (hb.classList.contains('sent')) return;
        hb.classList.add('sent'); buzz(10); send({ type: s.hostAction.type });
        setTimeout(() => hb.classList.remove('sent'), 1500);
      };
    } else hb.style.display = 'none';
  }

  // Music (Spotify, controlled by the host)
  function renderMusic(m) {
    $('mbar').classList.toggle('on', !!m.available && (m.active || m.host));
    $('mtxt').textContent = m.active && m.title ? `${m.playing ? '♪' : '⏸'} ${m.title} – ${m.artist}` : t('♪ Nothing playing');
    $('mctl').classList.toggle('on', !!m.host);
    $('mPlay').textContent = m.playing ? '⏸' : '▶';
    $('mDuck').classList.toggle('sel', !!m.duck);
  }
  $('mPrev').onclick = () => send({ type: 'music', action: 'prev' });
  $('mPlay').onclick = () => { $('mPlay').textContent = $('mPlay').textContent === '⏸' ? '▶' : '⏸'; send({ type: 'music', action: 'toggle' }); };
  $('mNext').onclick = () => send({ type: 'music', action: 'next' });
  $('mDuck').onclick = () => { $('mDuck').classList.toggle('sel'); send({ type: 'music', action: 'duck_toggle' }); };

  // Clubs & aim. A club changes on the press itself (the turn state carries the whole bag); the screen follows.
  let clubPend = null;
  function showClub() {
    const s = state;
    $('clubTxt').textContent = t(s.club.name);
    $('clubDist').textContent = s.club.putter && !s.range ? t('{d} m to the hole', { d: s.dist })
      : s.range ? t('max ~{m} m', { m: s.club.max }) : t('max ~{m} m · pin {d} m', { m: s.club.max, d: s.dist });
  }
  function changeClub(dir) {
    const s = state;
    if (s?.phase === 'turn' && s.clubs && !swing.armed) {
      s.ci = (s.ci + dir + s.clubs.length) % s.clubs.length; s.club = s.clubs[s.ci];
      clubPend = { ci: s.ci, turnId: s.turnId, t: performance.now() };
      showClub(); updateModeUI(); buzz(6);
    }
    send({ type: 'club', dir });
  }
  for (const [id, dir] of [['clubPrev', -1], ['clubNext', 1]]) {
    $(id).addEventListener('pointerdown', (e) => { if (e.button === 0) { e.preventDefault(); changeClub(dir); } });
  }
  function holdRepeat(el, fn) {
    let timer = null;
    const stop = () => { clearInterval(timer); timer = null; };
    el.addEventListener('pointerdown', (e) => { e.preventDefault(); fn(1); let n = 0; timer = setInterval(() => fn(++n > 16 ? 3 : 1), 35); });   // small, frequent steps: the aim line glides
    for (const ev of ['pointerup', 'pointerleave', 'pointercancel']) el.addEventListener(ev, stop);
  }
  // the range's settings: putt length (or random), weather, wind speed and where it blows (↑ = toward the target)
  let psLocal = null, psT = 0;
  const DIRS = [[45, '↖'], [0, '↑'], [315, '↗'], [90, '←'], [null, ''], [270, '→'], [135, '↙'], [180, '↓'], [225, '↘']];
  function renderPrac() {
    const s = state, P = s?.pset;
    renderAna();
    $('pracSet').classList.toggle('on', !!P);         // in the gear's panel
    if (!P || !$('settings').classList.contains('on')) return;
    $('psPL').textContent = t('Putt length'); $('psWL').textContent = t('Weather'); $('psSL').textContent = t('Wind'); $('psBL').textContent = t('Ball');
    const bb = $('psBall'); bb.innerHTML = '';
    for (const [v, label] of s.balls || []) {
      const b = document.createElement('button'); b.textContent = t(label); b.classList.toggle('sel', P.ball === v); b.dataset.ball = v;
      b.onclick = () => pset({ ball: v }); bb.append(b);
    }
    $('psPutt').style.display = s.drill === 'putt' ? '' : 'none';
    const spot = P.spot && Math.hypot(P.spot[0], P.spot[1]);
    $('ppVal').textContent = spot ? t('{d} m', { d: spot.toFixed(1) }) : P.putt ? t('{d} m', { d: P.putt }) : t('Random');
    $('ppRand').textContent = t('Random'); $('ppRand').classList.toggle('sel', !P.putt && !spot);
    const G = s.drill === 'putt' && s.green;
    $('psGreenBox').style.display = G ? '' : 'none';
    if (G) { $('psGL').textContent = t('Tap the green where you want to putt from · lighter is higher'); drawGreen(G, P.spot || G.ball); }
    const wb = $('psWeather'); wb.innerHTML = '';
    for (const [v, label] of s.weathers || []) {
      const b = document.createElement('button'); b.textContent = t(label); b.classList.toggle('sel', P.weather === v);
      b.onclick = () => pset({ weather: v }); wb.append(b);
    }
    $('wsVal').textContent = P.wind ? `${P.wind} m/s` : t('Calm');
    const db = $('psDir'); db.innerHTML = ''; db.classList.toggle('calm', !P.wind);
    for (const [deg, arrow] of DIRS) {
      if (deg == null) { const c = document.createElement('span'); c.textContent = t('Wind'); db.append(c); continue; }
      const b = document.createElement('button'); b.textContent = arrow; b.classList.toggle('sel', P.dir === deg);
      b.onclick = () => pset({ dir: deg }); db.append(b);
    }
  }
  // ---- the practice green, seen from above as on the big screen's map (up = down the range): shaded by height,
  // a contour every 5 cm, arrows downhill; the cup and where the ball is. A tap picks where the next putt is from.
  const gm = { key: '', bg: null, k: 1, W: 0, info: null };
  function greenHeight(G, dx, dz) {                       // dx, dz from the cup
    const gx = dx - G.c[0], gz = dz - G.c[1];
    let y = G.s[0] * gx + G.s[1] * gz;
    if (G.tier) { const n = G.tier.n, l = Math.hypot(n[0], n[1]) || 1; y += G.tier.h * smooth(-2.5, 2.5, (n[0] * gx + n[1] * gz) / l); }
    return y;
  }
  const gmTo = (dx, dz) => [gm.W / 2 - (dx - gm.info.c[0]) * gm.k, gm.W / 2 - (dz - gm.info.c[1]) * gm.k];
  const gmFrom = (px, py) => [gm.info.c[0] - (px - gm.W / 2) / gm.k, gm.info.c[1] - (py - gm.W / 2) / gm.k];
  function drawGreen(G, ball) {
    const cv = $('psGreen'), dpr = Math.min(2, devicePixelRatio || 1), W = Math.round((cv.clientWidth || 200) * dpr);
    if (cv.width !== W) cv.width = cv.height = W;
    gm.W = W; gm.info = G; gm.k = (W / 2 - 4 * dpr) / (G.r + 1.2);
    const key = JSON.stringify([W, G.r, G.c, G.s, G.tier]);
    if (gm.key !== key) {                                  // the green itself: only when it changes
      gm.key = key;
      const bg = gm.bg = document.createElement('canvas'); bg.width = bg.height = W;
      const c = bg.getContext('2d'), img = c.createImageData(W, W), hs = new Float32Array(W * W);
      let lo = Infinity, hi = -Infinity;
      for (let py = 0; py < W; py++) for (let px = 0; px < W; px++) {
        const [dx, dz] = gmFrom(px + 0.5, py + 0.5), y = greenHeight(G, dx, dz);
        hs[py * W + px] = y;
        if (Math.hypot(dx - G.c[0], dz - G.c[1]) <= G.r) { lo = Math.min(lo, y); hi = Math.max(hi, y); }
      }
      for (let py = 0; py < W; py++) for (let px = 0; px < W; px++) {
        const [dx, dz] = gmFrom(px + 0.5, py + 0.5), e = Math.hypot(dx - G.c[0], dz - G.c[1]), i = py * W + px, k = i * 4;
        if (e > G.r + 1.2) continue;
        if (e > G.r) { img.data[k] = 84; img.data[k + 1] = 140; img.data[k + 2] = 64; img.data[k + 3] = 255; continue; }   // the collar
        const y = hs[i], u = hi > lo ? (y - lo) / (hi - lo) : 0.5;
        const line = px + 1 < W && py + 1 < W && (Math.floor(y / 0.05) !== Math.floor(hs[i + 1] / 0.05) || Math.floor(y / 0.05) !== Math.floor(hs[i + W] / 0.05));
        const f = line ? 0.82 : 1;
        img.data[k] = (70 + 90 * u) * f; img.data[k + 1] = (138 + 92 * u) * f; img.data[k + 2] = (66 + 70 * u) * f; img.data[k + 3] = 255;
      }
      c.putImageData(img, 0, 0);
      c.strokeStyle = 'rgba(20,50,20,.55)'; c.fillStyle = 'rgba(20,50,20,.55)'; c.lineWidth = 1.4 * dpr;
      const step = G.r / 2.6;
      for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) {   // downhill arrows
        const dx = G.c[0] + a * step, dz = G.c[1] + b * step;
        if (Math.hypot(a * step, b * step) > G.r - 2) continue;
        const e = 0.05, gx = (greenHeight(G, dx + e, dz) - greenHeight(G, dx - e, dz)) / (2 * e), gz = (greenHeight(G, dx, dz + e) - greenHeight(G, dx, dz - e)) / (2 * e);
        const g = Math.hypot(gx, gz);
        if (g < 0.003) continue;
        const [px, py] = gmTo(dx, dz), L = Math.min(1, g / 0.05) * step * gm.k * 0.55 + 4 * dpr, ux = gx / g, uy = gz / g;   // downhill on screen: (gx, gz)
        const tx = px + ux * L / 2, ty = py + uy * L / 2;
        c.beginPath(); c.moveTo(px - ux * L / 2, py - uy * L / 2); c.lineTo(tx, ty); c.stroke();
        c.beginPath(); c.moveTo(tx, ty); c.lineTo(tx - ux * 5 * dpr - uy * 3 * dpr, ty - uy * 5 * dpr + ux * 3 * dpr);
        c.lineTo(tx - ux * 5 * dpr + uy * 3 * dpr, ty - uy * 5 * dpr - ux * 3 * dpr); c.fill();
      }
    }
    const c = cv.getContext('2d');
    c.clearRect(0, 0, W, W); c.drawImage(gm.bg, 0, 0);
    const [cx, cy] = gmTo(0, 0);
    if (ball) {
      const [bx, by] = gmTo(ball[0], ball[1]);
      c.setLineDash([4 * dpr, 4 * dpr]); c.strokeStyle = 'rgba(255,255,255,.8)'; c.lineWidth = 1.5 * dpr;
      c.beginPath(); c.moveTo(bx, by); c.lineTo(cx, cy); c.stroke(); c.setLineDash([]);
      c.fillStyle = '#fff'; c.strokeStyle = '#123'; c.lineWidth = 1.5 * dpr;
      c.beginPath(); c.arc(bx, by, 5 * dpr, 0, 7); c.fill(); c.stroke();
    }
    c.fillStyle = '#111'; c.beginPath(); c.arc(cx, cy, 4 * dpr, 0, 7); c.fill();          // the cup and its flag
    c.strokeStyle = '#fff'; c.lineWidth = 1.5 * dpr; c.beginPath(); c.moveTo(cx, cy); c.lineTo(cx, cy - 16 * dpr); c.stroke();
    c.fillStyle = '#e8402a'; c.beginPath(); c.moveTo(cx, cy - 16 * dpr); c.lineTo(cx + 9 * dpr, cy - 13 * dpr); c.lineTo(cx, cy - 10 * dpr); c.fill();
  }
  $('psGreen').addEventListener('pointerdown', (e) => {
    const G = state?.green;
    if (!G || !gm.info) return;
    const r = e.currentTarget.getBoundingClientRect(), s = gm.W / r.width;
    const [dx, dz] = gmFrom((e.clientX - r.left) * s, (e.clientY - r.top) * s), d = Math.hypot(dx, dz);
    if (Math.hypot(dx - G.c[0], dz - G.c[1]) > G.r - 0.6 || d < 1 || d > (state.puttMax || 20)) { buzz(30); return; }   // off the green, or too close / far
    pset({ spot: [Math.round(dx * 10) / 10, Math.round(dz * 10) / 10] });
  });
  // ---- the range: the last ball's swing and flight (a tap shows all of it)
  let anaFull = false;
  function renderAna() {
    const el = $('anaCard'), A = state?.phase === 'turn' && state.ana, rep = A && I18N.swingReport(A.a, A.s);
    el.classList.toggle('on', !!rep);
    el.classList.toggle('full', anaFull);
    $('pracBox').classList.toggle('ana', !!rep);
    if (!rep) return;
    el.innerHTML = '';
    const s = document.createElement('div'); s.className = 'short';         // folded: one line, the tip first
    const sb = document.createElement('b'); sb.textContent = rep.tip;
    s.append(sb, ' · ' + rep.flight);
    el.append(s);
    const h = document.createElement('div'); h.className = 'head'; h.textContent = rep.head;
    const sm = document.createElement('small'); sm.textContent = t(anaFull ? 'tap to fold' : 'tap for more'); h.append(sm);
    el.append(h);
    for (const [cls, txt] of [['line', rep.flight], ['line', rep.shape], ['line', rep.swing], ['tip', rep.tip], ['sum', rep.sum]]) {
      if (!txt) continue;
      const d = document.createElement('div'); d.className = cls; d.textContent = txt; el.append(d);
    }
  }
  $('anaCard').addEventListener('click', () => { anaFull = !anaFull; buzz(6); renderAna(); });
  /** Change a setting: shown at once, the screen applies it (and echoes it back in the next state). */
  function pset(m) {
    if (!state?.pset || swing.armed) return;
    if (m.putt != null) m = { ...m, spot: null };          // a length: putts from all round the cup again
    Object.assign(state.pset, m); psLocal = { ...psLocal, ...m }; psT = performance.now(); renderPrac(); buzz(6);
    send({ type: 'pracset', ...m });
  }
  $('ppMinus').addEventListener('click', () => pset({ putt: Math.max(1, (state.pset.putt || 6) - 1) }));
  $('ppPlus').addEventListener('click', () => pset({ putt: Math.min(state.puttMax || 20, (state.pset.putt || 4) + 1) }));
  $('ppRand').addEventListener('click', () => pset({ putt: 0 }));
  $('wsMinus').addEventListener('click', () => pset({ wind: Math.max(0, state.pset.wind - 1) }));
  $('wsPlus').addEventListener('click', () => pset({ wind: Math.min(state.windMax || 15, state.pset.wind + 1) }));
  for (const b of $('drillRow').querySelectorAll('[data-d]')) b.addEventListener('click', () => {
    if (swing.armed || b.classList.contains('sel')) return;
    for (const o of $('drillRow').querySelectorAll('[data-d]')) o.classList.toggle('sel', o === b);
    buzz(8); send({ type: 'drill', value: b.dataset.d });
  });
  // the big map on the screen: only the player on the turn has this button; the screen closes it at the swing
  let mapOn = false;
  function showMap(on) { mapOn = on; $('mapBtn').classList.toggle('sel', on); $('mapBtn').textContent = t(on ? 'Close map' : 'Map'); }
  $('mapBtn').addEventListener('pointerdown', (e) => {
    if (e.button) return;
    e.preventDefault(); showMap(!mapOn); buzz(8); send({ type: 'map', on: mapOn });
  });
  // while any aim control is held, the display fades your golfer so the aim line is easy to see
  for (const id of ['aimL', 'aimR']) {
    const el = $(id);
    el.addEventListener('pointerdown', () => send({ type: 'aiming', on: true }));
    for (const ev of ['pointerup', 'pointerleave', 'pointercancel']) el.addEventListener(ev, () => send({ type: 'aiming', on: false }));
  }
  holdRepeat($('aimL'), (k) => send({ type: 'aim', delta: -0.25 * k }));
  holdRepeat($('aimR'), (k) => send({ type: 'aim', delta: 0.25 * k }));

  // Settings
  $('gear').onclick = () => {
    $('settings').classList.add('on'); anaFull = false; renderPrac();   // the range's settings draw once they show
    $('leaveBtn').textContent = t(state?.canEnd ? 'End practice' : 'Leave game');
  };
  $('closeSettings').onclick = () => $('settings').classList.remove('on');
  $('leaveBtn').onclick = async () => {
    if (state?.canEnd) {                                  // the range's host: the gear's button ends the practice
      if (!await Dialog.ask(t('End practice?'), { ok: 'End practice', danger: true })) return;
      $('settings').classList.remove('on');
      send({ type: 'end_practice' });
      return;
    }
    if (!await Dialog.ask(t('Leave this game? Your score will be removed.'), { ok: 'Leave', danger: true })) return;
    if (!me) return;                                    // the room closed while the question was open
    wsSend({ type: 'leave' });          // the server forgets this player; joining again makes a new one
    store.set('token_' + room, null);
    toJoin();
  };
  $('sens').value = sens; $('sensVal').textContent = `×${(+sens).toFixed(2)}`;
  $('sens').oninput = (e) => { sens = +e.target.value; store.set('sens', sens); $('sensVal').textContent = `×${sens.toFixed(2)}`; };
  $('modeMotion').onclick = () => { if (!motionAvailable) { Dialog.tell(t('Motion sensors are not available on this device/page (HTTPS is required).')); return; } mode = 'motion'; store.set('mode', mode); updateModeUI(); };
  $('modeTouch').onclick = () => { mode = 'touch'; store.set('mode', mode); updateModeUI(); };

  function updateModeUI() {
    $('modeMotion').classList.toggle('sel', mode === 'motion');
    $('modeTouch').classList.toggle('sel', mode === 'touch');
    const putter = state?.club?.putter;
    $('aimRow').classList.toggle('off', mode === 'motion');   // ◀ ▶ for touch; motion aims by turning
    $('pad').classList.toggle('split', mode === 'motion');     // motion: top half turns, bottom half swings
    $('padAim').textContent = t('HOLD & TURN to aim');
    showMap(mapOn);
    if (mode === 'motion') {
      $('padLabel').textContent = t('HOLD & SWING');
      $('padHint').textContent = t(putter
        ? 'Hold the pad, draw the phone back gently, then stroke through.'
        : 'Hold the pad with your thumb, grip the phone like a club, swing back and through.')

    } else {
      $('padLabel').textContent = t('DRAG DOWN');
      $('padHint').textContent = t('Drag down to set power, then let go to swing. Drift sideways to hook/slice.');
    }
  }

  function setPower(p) { $('power').style.height = `${Math.min(1.15, Math.max(0, p)) / 1.15 * 100}%`; }

  // ------------------------------------------------------------------ swing
  const pad = $('pad');
  const swing = { armed: false, fired: false, started: false, ang: [0, 0, 0], n: null, top: false, rate0: null, maxBack: 0, t0: 0, x0: 0, y0: 0, pull: 0,
    q: [1, 0, 0, 0], down: null, maxLift: 0, v: [0, 0, 0], vmax: 0, amax: 0, aw: null, handOk: false, g0: null };
  let lefty = store.get('lefty', false);           // which hand swings: learnt from the swings themselves (onMotion)

  function resetSwing() {
    Object.assign(swing, { armed: false, fired: false, started: false, ang: [0, 0, 0], n: null, top: false, rate0: null, maxBack: 0, pull: 0, q: [1, 0, 0, 0], down: null, maxLift: 0, v: [0, 0, 0], vmax: 0, amax: 0, aw: null, handOk: false });
    pad.classList.remove('held');
    setPower(0);
  }

  // ---- live club pose -> display (about 60 per second, newest wins: s = send time)
  // f = live clubface angle in degrees, signed by where the ball would go (+ = right), so the
  // big screen can show a face meter while you swing (nobody looks at the phone mid-swing).
  let lastPoseSent = 0, lastPoseVal = 0, lastFaceVal = 0;
  function sendPose(a, force = false, f = 0) {
    const now = performance.now();
    if (!force && (now - lastPoseSent < 15 || (Math.abs(a - lastPoseVal) < 0.01 && Math.abs(f - lastFaceVal) < 0.5))) return;
    lastPoseSent = now; lastPoseVal = a; lastFaceVal = f;
    send({ type: 'pose', a: Math.round(a * 1000) / 1000, f: Math.round(f * 10) / 10, l: lefty, s: Math.round(performance.timeOrigin + now) }, !force);
  }

  // ---- phone attitude from the OS sensor fusion (deviceorientation).
  // We only use beta/gamma to get the world "up" direction in phone coordinates:
  // up = (-sinG cosB, sinB, cosG cosB). Built from the rotation matrix, so it stays
  // valid even near the Euler-angle gimbal lock when the phone is held upright.
  let up = null, oriT = 0;
  const onOrient = (e) => {
    if (e.beta == null || e.gamma == null) return;
    const b = e.beta * Math.PI / 180, g = e.gamma * Math.PI / 180;
    up = [-Math.sin(g) * Math.cos(b), Math.sin(b), Math.cos(g) * Math.cos(b)];
    oriT = performance.now();
    updateGrip();
  };
  const haveUp = () => up && performance.now() - oriT < 500;

  // ---- grip detection: which phone axis points along the "shaft" (vertical at address)
  let gripState = '';
  function updateGrip() {
    if (!state || state.phase !== 'turn' || mode !== 'motion' || swing.started) return;
    const ax = up.map(Math.abs);
    let txt, cls;
    if (ax[1] > 0.7) { txt = up[1] < 0 ? '✓ Grip OK – phone upright, top pointing down' : '✓ Grip OK – phone upright'; cls = 'ok'; }
    else if (ax[0] > 0.7) { txt = '✓ Grip OK – phone held sideways'; cls = 'ok'; }
    else if (ax[2] > 0.7) { txt = '⚠ Phone is flat – hold it upright like a club grip'; cls = 'bad'; }
    else { txt = 'Hold the phone like a club grip, pointing at the ball'; cls = ''; }
    if (txt !== gripState) { gripState = txt; $('grip').textContent = t(txt); $('grip').className = cls; }
  }

  // ---- quaternion helpers ([w, x, y, z])
  function qmul(a, b) {
    return [a[0] * b[0] - a[1] * b[1] - a[2] * b[2] - a[3] * b[3],
            a[0] * b[1] + a[1] * b[0] + a[2] * b[3] - a[3] * b[2],
            a[0] * b[2] - a[1] * b[3] + a[2] * b[0] + a[3] * b[1],
            a[0] * b[3] + a[1] * b[2] - a[2] * b[1] + a[3] * b[0]];
  }
  function qintegrate(q, wDeg, dt) {
    const wx = wDeg[0] * Math.PI / 180, wy = wDeg[1] * Math.PI / 180, wz = wDeg[2] * Math.PI / 180;
    const m = Math.hypot(wx, wy, wz);
    if (m < 1e-9) return q;
    const h = m * dt / 2, s = Math.sin(h) / m;
    const r = qmul(q, [Math.cos(h), wx * s, wy * s, wz * s]);
    const n = Math.hypot(...r);
    return r.map(v => v / n);
  }
  /** Rotate vector v by quaternion q. */
  function qrot(q, v) {
    const [w, x, y, z] = q;
    const tx = 2 * (y * v[2] - z * v[1]), ty = 2 * (z * v[0] - x * v[2]), tz = 2 * (x * v[1] - y * v[0]);
    return [v[0] + w * tx + (y * tz - z * ty), v[1] + w * ty + (z * tx - x * tz), v[2] + w * tz + (x * ty - y * tx)];
  }
  const smooth = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

  /**
   * Power cap from the swing itself, so only a real golf swing reaches full power.
   *  - lift: how far the "shaft" (the phone direction that pointed at the ground at
   *    address) was raised. A golf backswing raises it to about horizontal (90°+);
   *    a flat table-tennis / baseball style swing hardly raises it at all.
   *  - back: total rotation on the swing axis (a short wrist flick is small).
   *  - hands: how fast the hands went on the way down. A flick of the wrist spins a phone as fast as a
   *    big swing does - a real club can't be flicked like that, a phone can - but the hands hardly
   *    move: under 1.5 m/s is a flick, from an easy swing's 4 m/s up it's a swing.
   */
  function powerCap(putter) {
    let cap = putter ? 0.2 + 0.95 * smooth(4, 26, swing.maxBack) : 0.25 + 0.9 * smooth(20, 95, swing.maxBack), why = 'short backswing';
    if (swing.down) {
      const capLift = putter ? 0.2 + 0.95 * smooth(2, 18, swing.maxLift) : 0.25 + 0.9 * smooth(15, 80, swing.maxLift);
      if (capLift < cap) { cap = capLift; why = 'lift the club higher (swing up and down, not sideways)'; }
    }
    const hands = putter ? null : handSpeed();
    if (hands != null) {
      const capHands = 0.25 + 0.9 * smooth(1.5, 3.5, hands * sens);
      if (capHands < cap) { cap = capHands; why = 'swing your arms, not just the wrists'; }
    }
    return { cap, why: cap < 0.95 ? why : '' };
  }
  /** The hands' top speed (m/s) since the top of the backswing - if every reading since came with the
   *  accelerometer's, and it read anything at all (a phone without one may send zeros). */
  /** A hard swing anywhere from 100% to 200% of full speed is a clean full shot; only well past that does it
   *  turn into an over-swing (more distance, less control). */
  const plateau = (r) => r <= 1 ? r : r <= 2 ? 1 : Math.min(1.15, 1 + (r - 2) * 0.15);
  /** A putting stroke is gentle: the low end is stretched so a soft tap still rolls the ball a metre or two
   *  (30°/s: 17%, about 1.5 m) while a full stroke stays where it was. */
  const strokePower = (r, putter) => putter && r > 0 && r < 1 ? r ** 0.75 : plateau(r);
  const handSpeed = () => swing.handOk && swing.amax > 3 ? swing.vmax : null;

  /** Rotation angle (deg) of q about unit axis n (swing–twist decomposition). */
  function twistAbout(q, n) {
    let a = 2 * Math.atan2(q[1] * n[0] + q[2] * n[1] + q[3] * n[2], q[0]) * 180 / Math.PI;
    if (a > 180) a -= 360; if (a < -180) a += 360;
    return a;
  }
  /** Unit axis of the rotation q (null when it has hardly turned). */
  function qaxis(q) {
    const l = Math.hypot(q[1], q[2], q[3]);
    return l > 1e-3 ? [q[1] / l, q[2] / l, q[3] / l] : null;
  }

  /**
   * Clubface angle: how far the phone has rotated about the shaft (the direction that pointed at the
   * ground at address) since address, signed by where it sends the ball: + = right. A clockwise turn seen
   * from above points the face right of the target whichever hand swings - open for a right-hander,
   * closed for a left-hander - so the ball needs no hand to know where it goes; only the words do.
   */
  function faceAngle(q = swing.q) {
    if (swing.down) return twistAbout(q, swing.down);
    // Fallback without orientation data: twist about the phone's long axis (its width, if the swing turns about the long one).
    return twistAbout(q, swing.n && Math.abs(swing.n[1]) > 0.7 ? [1, 0, 0] : [0, 1, 0]) * 0.6;
  }

  function fire(power, curve, face = curve * 14, sw = null) {   // sw: the motion swing's timing, for the range's analysis
    if (swing.fired || !state || state.phase !== 'turn') return;
    swing.fired = true; anaFull = false;
    buzz(state?.club?.putter ? 15 : 25 + Math.round(Math.min(1, power) * 35));   // contact: a tap, stronger for a big hit
    power = Math.min(1.15, Math.max(0.02, power));
    curve = Math.max(-1.2, Math.min(1.2, curve));
    setPower(power);
    pad.classList.remove('held');
    send({ type: 'shot', power, curve, face: Math.round(face * 10) / 10, l: lefty, turnId: state.turnId, ...(sw ? { sw } : {}) });
    const putter = !!state?.club?.putter;
    const right = curve > 0;
    const side = putter
      ? t(Math.abs(curve) < 0.01 ? 'on line' : right ? 'pushed right →' : '← pulled left')
      : Math.abs(curve) < 0.1 ? t('straight') : I18N.curve(right, Math.abs(curve) >= 0.64, lefty).toLowerCase() + (right ? ' →' : ' ←');
    $('lastShot').textContent = t('Power {p}% · {side}', { p: Math.round(power * 100), side });
  }

  pad.addEventListener('pointerdown', (e) => {
    if (!state || state.phase !== 'turn' || swing.fired) return;
    e.preventDefault();
    try { pad.setPointerCapture(e.pointerId); } catch {}
    const r = pad.getBoundingClientRect();
    if (mode === 'motion' && e.clientY < r.top + r.height / 2) {   // top half: hold and turn to aim
      if (!motionAvailable) { $('lastShot').textContent = t('Motion sensors unavailable – use the ◀ ▶ buttons'); return; }
      aimHold = true; aimAcc = 0; $('padAim').classList.add('held');
      send({ type: 'aiming', on: true });
      return;
    }
    swing.armed = true; swing.started = false; swing.ang = [0, 0, 0]; swing.n = null; swing.top = false; swing.rate0 = null; swing.maxBack = 0; swing.q = [1, 0, 0, 0]; swing.maxLift = 0;
    swing.v = [0, 0, 0]; swing.vmax = 0; swing.amax = 0; swing.aw = null; swing.handOk = false; swing.g0 = lastInc;
    swing.down = haveUp() ? up.map(v => -v) : null;
    swing.x0 = e.clientX; swing.y0 = e.clientY; swing.pull = 0;
    pad.classList.add('held');
    send({ type: 'pad', held: true });            // display hides markers / slope arrows while held
  });
  pad.addEventListener('pointermove', (e) => {
    if (!swing.armed || swing.fired || mode !== 'touch') return;
    swing.pull = Math.max(0, (e.clientY - swing.y0) / (pad.clientHeight * 0.6)) * 1.15;
    setPower(swing.pull);
    sendPose(-Math.min(1, swing.pull) * (state?.club?.putter ? 0.55 : 2.3), false, touchCurve(e) * 14);
    if (swing.pull > 0.05 && !swing.started) { swing.started = true; send({ type: 'swing_start' }); }
  });
  function touchCurve(e) {
    const c = (e.clientX - swing.x0) / (pad.clientWidth * 0.5);
    return Math.abs(c) < 0.15 ? 0 : c * 0.5;
  }
  const release = (e) => {
    if (aimHold) { aimHold = false; $('padAim').classList.remove('held'); send({ type: 'aiming', on: false }); return; }
    if (!swing.armed) return;
    swing.armed = false;
    send({ type: 'pad', held: false });
    pad.classList.remove('held');
    if (swing.fired) return;
    if (mode === 'touch') {
      if (swing.pull < 0.03) { setPower(0); sendPose(0, true); return; }
      fire(swing.pull, touchCurve(e));
    } else {
      sendPose(0, true);
      if (swing.started) {
        send({ type: 'swing_cancel' });
        $('lastShot').textContent = t('Swing cancelled – keep holding the pad through the swing');
      }
    }
  };
  pad.addEventListener('pointerup', release);
  pad.addEventListener('pointercancel', release);

  // ---- motion mode: the pad's top half is the turn button - hold it and turn on the spot (any grip) to
  // aim; the bottom half is the swing.
  const AIM_GAIN = 0.6;                       // aim degrees per degree turned
  let aimAcc = 0, aimSentT = 0, aimHold = false;
  function aimBy(yawRate, dt, now) {          // yawRate: deg/s about the vertical, + = anticlockwise from above (left)
    aimAcc += yawRate * dt;
    if (now - aimSentT > 50 && Math.abs(aimAcc) > 0.05) {
      const d = Math.max(-5, Math.min(5, -aimAcc * AIM_GAIN));
      send({ type: 'aim', delta: d });
      aimAcc = 0; aimSentT = now;
    }
  }
  /** World up in phone coordinates: from the orientation sensor, or else from gravity in the accelerometer. */
  function upNow() {
    if (haveUp()) return up;
    const g = lastInc, n = g && Math.hypot(g[0], g[1], g[2]);
    return n > 6 && n < 14 ? g.map(v => v / n) : null;
  }

  // Motion. The club angle is the gyro summed about one axis held in the phone - the way the phone
  // turned at the start of the backswing, so it suits however the phone sits in the hands - stepped by
  // the real time between readings (up to 0.1 s: readings missed while the page was busy still count
  // as time the club turned). Impact = back at the address angle; speed = the gyro about the axis
  // there, straight off the sensor; face (twist about the shaft) = curve. The phone's orientation,
  // integrated as well, only gives the face, the lift and the hands' speed: neither the club angle nor
  // the speed rests on it, so an error in it - a fast swing, a missed reading - takes no power away.
  let lastT = 0, lastInc = null;
  const onMotion = (e) => {
    const rr = e.rotationRate;
    if (!rr || rr.alpha == null) return;
    if (!motionAvailable) { motionAvailable = true; if (store.get('mode', 'motion') === 'motion') { mode = 'motion'; updateModeUI(); } }
    const now = performance.now();
    const dt = lastT ? Math.min(0.1, (now - lastT) / 1000) : 0.016;
    lastT = now;
    const w = [rr.beta || 0, rr.gamma || 0, rr.alpha || 0]; // deg/s about phone x, y, z
    const inc = e.accelerationIncludingGravity?.x != null ? e.accelerationIncludingGravity : null;
    if (inc) lastInc = [inc.x, inc.y, inc.z];

    if (aimHold && state?.phase === 'turn') {    // the turn button held: turning on the spot aims
      const U = upNow();
      if (U) aimBy(w[0] * U[0] + w[1] * U[1] + w[2] * U[2], dt, now);
      return;
    }
    if (mode !== 'motion' || !swing.armed || swing.fired) return;

    const putter = !!state?.club?.putter;
    const mag = Math.hypot(w[0], w[1], w[2]);
    for (let i = 0; i < 3; i++) swing.ang[i] += w[i] * dt;
    swing.q = qintegrate(swing.q, w, dt);
    // The phone's own acceleration in the address frame - as the browser gives it without gravity, or
    // else with it, less gravity as measured at address - summed into the hands' velocity.
    const lin = e.acceleration;
    const aw = lin && lin.x != null ? qrot(swing.q, [lin.x, lin.y, lin.z])
      : inc && swing.g0 ? qrot(swing.q, [inc.x, inc.y, inc.z]).map((v, i) => v - swing.g0[i]) : null;
    if (!aw) swing.handOk = false;
    else {
      if (swing.aw) {
        for (let i = 0; i < 3; i++) swing.v[i] += (aw[i] + swing.aw[i]) / 2 * dt;
        swing.vmax = Math.max(swing.vmax, Math.hypot(swing.v[0], swing.v[1], swing.v[2]));
      }
      swing.amax = Math.max(swing.amax, Math.hypot(aw[0], aw[1], aw[2]));
    }
    swing.aw = aw;

    const minBack = putter ? 3 : 25;
    const U = !swing.started ? upNow() : null;   // the swing starts from turning about a level axis, not the vertical
    if (!swing.started) {
      if (mag < (putter ? 3 : 12)) {                     // still at address: re-zero (a short putt's backswing is slow)
        swing.ang = [0, 0, 0]; swing.q = [1, 0, 0, 0]; swing.maxLift = 0; swing.v = [0, 0, 0];
        if (inc) swing.g0 = lastInc;
        if (haveUp()) swing.down = up.map(v => -v);
        sendPose(0);
        return;
      }
      const turned = Math.hypot(swing.ang[0], swing.ang[1], swing.ang[2]);
      const ay = U ? swing.ang[0] * U[0] + swing.ang[1] * U[1] + swing.ang[2] * U[2] : 0;
      const level = U ? Math.hypot(swing.ang[0] - ay * U[0], swing.ang[1] - ay * U[1], swing.ang[2] - ay * U[2]) : turned;
      sendPose(-level * Math.PI / 180);
      if (level > minBack) {                              // the swing's axis: the way the phone has turned so far
        swing.started = true; swing.top = false; swing.n = swing.ang.map(a => a / turned); swing.rate0 = null; swing.t0 = now;
        send({ type: 'swing_start' });
      }
      return;
    }
    const n = swing.n;
    const cur = swing.ang[0] * n[0] + swing.ang[1] * n[1] + swing.ang[2] * n[2];   // >0: club is behind the address position
    const rate = -(w[0] * n[0] + w[1] * n[1] + w[2] * n[2]);                          // >0: moving back toward the ball
    const gain = swing.rate0 == null ? 0 : rate - swing.rate0;      // since the last reading
    swing.rate0 = rate;
    if (cur > swing.maxBack) {                              // the hands stop for a moment at the top: their speed counts from there
      swing.maxBack = cur; swing.tTop = now; swing.v = [0, 0, 0]; swing.vmax = 0; swing.amax = 0; swing.handOk = !!aw;
    }
    const full = (putter ? 320 : 800) / sens;
    if (!swing.top && rate > full * 0.01 && cur < swing.maxBack * 0.95) {
      swing.top = true;
      // Which hand: a right-hander takes the club back clockwise seen from above (the axis of the turn to
      // the top tips down toward them), a left-hander anticlockwise. An upright stroke - a putt - can't tell.
      const nt = qaxis(swing.q), side = nt && swing.down ? nt[0] * swing.down[0] + nt[1] * swing.down[1] + nt[2] * swing.down[2] : 0;
      if (!putter && Math.abs(side) > 0.2 && (side < 0) !== lefty) { lefty = side < 0; store.set('lefty', lefty); }
    }
    if (swing.down) {
      // shaft elevation in the address frame: -90° at address, ~0° when horizontal
      const sh = qrot(swing.q, swing.down);
      const elev = Math.asin(Math.max(-1, Math.min(1, -(sh[0] * swing.down[0] + sh[1] * swing.down[1] + sh[2] * swing.down[2])))) * 180 / Math.PI;
      swing.maxLift = Math.max(swing.maxLift, elev + 90);
    }
    sendPose(Math.max(-2.6, -cur * Math.PI / 180), false, faceAngle());
    if (rate > 0) setPower(strokePower(rate / full, putter));
    // impact: the club is back at the ball, or will be before the next sensor reading arrives (half a tick ahead)
    if (swing.maxBack >= minBack && cur - rate * dt * 0.5 <= swing.maxBack * 0.04 && rate > 0) {
      // Face and speed as the club meets the ball: this reading can come up to a sensor tick early (or
      // late), and the rest of the way still turns the face - on a tilted swing plane also about 'down',
      // reading a few degrees open - and still speeds the club up, both more or less by where the tick
      // fell. So both are carried on to that moment.
      const ahead = Math.max(-0.05, Math.min(0.05, cur / rate));
      const face = faceAngle(qintegrate(swing.q, w, ahead));                     // + = the ball goes right
      const atBall = rate + gain * Math.max(-1, Math.min(1, ahead / dt));
      const curve = Math.abs(face) < (putter ? 1.5 : 2.5) ? 0 : face / 14;
      const { cap, why } = powerCap(putter);
      const raw = strokePower(atBall / full, putter), hands = putter ? null : handSpeed();
      fire(Math.min(raw, cap), curve, face, { bk: Math.round(swing.tTop - swing.t0), dn: Math.round(now - swing.tTop), top: Math.round(swing.maxBack),
        ...(hands != null ? { hands: Math.round(hands * 10) / 10 } : {}) });
      $('lastShot').textContent += t(' · face {o} {d}°', { o: t((face > 0) !== lefty ? 'open' : 'closed'), d: Math.abs(face).toFixed(0) });
      if (hands != null) $('lastShot').textContent += t(' · hands {v} m/s', { v: hands.toFixed(1) });
      if (raw > cap + 0.02 && why) $('lastShot').textContent += t(' — limited: {why}', { why: t(why) });
    } else if (now - swing.t0 > 6000) {
      swing.started = false; swing.ang = [0, 0, 0]; swing.n = null; swing.top = false; swing.rate0 = null; swing.maxBack = 0; swing.q = [1, 0, 0, 0]; swing.maxLift = 0; // re-address
      swing.v = [0, 0, 0]; swing.vmax = 0; swing.amax = 0; swing.handOk = false;
    }
  };

  // Motion sensors only run while they're needed: for ~2 s after joining (to find out whether this
  // phone has them) and during your own turn. The rest of the time they're off, so the phone isn't
  // woken up 60-100 times a second for nothing (battery, heat).
  let sensorsOn = false, probing = false;
  function updateSensors() {
    const want = probing || state?.phase === 'turn';
    if (want === sensorsOn) return;
    sensorsOn = want;
    const f = want ? 'addEventListener' : 'removeEventListener';
    window[f]('deviceorientation', onOrient);
    window[f]('devicemotion', onMotion);
  }

  // Language (this phone only)
  function langUI() {
    $('langZh').classList.toggle('sel', I18N.lang === 'zh');
    $('langEn').classList.toggle('sel', I18N.lang === 'en');
  }
  function switchLang(l) {
    I18N.setLang(l); langUI();
    if (state) render(); else if (info) showInfo(...info);
    if (lastMusic) renderMusic(lastMusic);
    updateModeUI();
    gripState = '';
  }
  $('langZh').onclick = () => switchLang('zh');
  $('langEn').onclick = () => switchLang('en');
  langUI();

  updateModeUI();

  // Draw the turn screen with the pad held and the power bar part-filled once, almost invisibly, as the
  // page loads: the GPU builds the programs for the pad's glow and the bar's gradient now, not in the
  // frames of the first swing (a few hundred ms there the first time on a device).
  (function warmUi() {
    const pw = $('power'), h0 = pw.style.height;
    document.body.classList.add('warmui'); pad.classList.add('held'); pw.style.height = '60%';
    let n = 0;
    const step = () => {
      if (++n < 4) { requestAnimationFrame(step); return; }
      document.body.classList.remove('warmui'); pad.classList.remove('held'); pw.style.height = h0;
    };
    requestAnimationFrame(step);
  })();

  // WebRTC's half-second set-up (the first RTCPeerConnection of a page) once the join screen is up,
  // rather than when "join" is pressed
  requestAnimationFrame(() => setTimeout(RTCLink.warm, 0));

  // reloaded into a new version mid-game (see reloadIfStale): straight back into the same room
  let autojoin = null;
  try { autojoin = sessionStorage.getItem('golf_autojoin'); sessionStorage.removeItem('golf_autojoin'); } catch {}
  if (autojoin && autojoin === room) $('joinBtn').click();
})();

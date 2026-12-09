// Language pack: Traditional Chinese (default) and English.
// Each page (big screen, every phone) picks its own language: ?lang=en|zh, else the saved choice.
// Source strings stay in English; t('Hole {n} · Par {p}', { n, p }) fills a template, and
// t(text) also translates finished English text (e.g. the state the display sends to phones)
// by matching it against the templates below.
(() => {
  const ZH = {
    // modes, rooms and remote viewers
    'Play together here': '本地一起玩', 'Everyone is in the room: scan the QR code with your phone': '大家在現場，掃 QR Code 加入',
    'Play online': '線上連線', 'Open a room: friends anywhere join with the room number': '開房間，朋友在各地用房號加入',
    "Friend's room number": '朋友的房號', 'Join': '加入', 'Online now: {p} players · {r} rooms': '目前線上：{p} 位玩家 · {r} 個房間',
    'Room {code}': '房號 {code}', 'Room {code} not found': '找不到房號 {code}',
    "Watching a friend's game · players here can scan the QR code": '正在觀看朋友的遊戲・這裡的玩家可以掃 QR Code 加入',
    "The host's screen isn't connected": '主畫面還沒連線', 'Waiting for it…': '等待中…',
    'Room number': '房號', 'Room {code} not found. Check the number on the big screen.': '找不到房號 {code}，請確認大螢幕上的號碼。',
    // ---- clubs, lies, scores
    'Driver': '1 號木', '3 Wood': '3 號木', '5 Iron': '5 號鐵', '7 Iron': '7 號鐵', '9 Iron': '9 號鐵',
    'Wedge': '劈起桿', 'Sand Wedge': '沙坑桿', 'Putter': '推桿',
    'Tee': '發球台', 'Fairway': '球道', 'Fringe': '果嶺邊', 'Rough': '長草區', 'Green': '果嶺',
    'Waste area': '荒地', 'Ice': '冰面', 'Lava': '熔岩', 'Bunker': '沙坑', 'Water': '水域', 'Out of bounds': '界外',
    'Hole in One!': '一桿進洞！', 'Albatross!': '信天翁！', 'Eagle!': '老鷹！', 'Birdie!': '小鳥！', 'Par': '標準桿',
    'Bogey': '柏忌', 'Double Bogey': '雙柏忌', 'Triple Bogey': '三柏忌',

    // ---- courses and holes
    'Greenfield Park': '綠野公園', 'Sun Mesa': '烈日高台', 'Maple Ridge': '楓葉山脊', 'Gale Coast': '疾風海岸',
    'Frost Peak': '霜雪峰', 'Ember Isle': '餘燼島', 'Sakura Garden': '櫻花庭園', 'Grand Tour': '全場巡禮',
    'Quick 3': '快速 3 洞', 'Random 9': '隨機 9 洞',
    'Meadows, a lake and a long par 5': '草原、湖泊和一個長距離 5 桿洞',
    'Desert: island green, mesa drop, sandy washes': '沙漠：島嶼果嶺、高台落差、沙溝',
    'Autumn woods, creeks and a mountain-top tee': '秋天的樹林、小溪和山頂發球台',
    'Windy links, pot bunkers and a sea cliff': '強風林克斯、壺型沙坑和海崖',
    'Winter: frozen lakes you can skate a ball across': '冬天：球可以滑過結冰的湖面',
    'Volcano: lava moats, a crater green, lava rivers': '火山：熔岩護城河、火山口果嶺、熔岩河',
    'Cherry blossoms, koi ponds and raked sand': '櫻花、錦鯉池和耙紋沙地',
    'All {n} holes': '全部 {n} 洞', '3 random holes': '隨機 3 洞', '9 random holes from every course': '從所有球場隨機選 9 洞',
    'Meadow Opener': '草原開場', 'Lake Hop': '跳湖', 'Long Winding': '蜿蜒長路', 'Sandy Short': '沙坑短洞',
    'Oasis Island': '綠洲島', 'Mesa Drop': '高台直落', 'Dry Wash': '乾河溝', 'Sidewinder': '蛇行彎道',
    'Punchbowl': '碗形果嶺', 'Twin Creeks': '雙溪', 'Summit': '山頂', 'Lakeside Bend': '湖畔彎道',
    'Pot Luck': '壺坑碰運氣', 'Sea Cliff': '海崖', 'Humps & Hollows': '丘與窪', 'Home Stretch': '最後衝刺',
    'Ice Rink': '溜冰場', 'Avalanche': '雪崩', 'Glacier Run': '冰河滑道', 'Snow Globe': '雪花球',
    'Lava Moat': '熔岩護城河', 'Caldera': '火山口', 'Obsidian Flow': '黑曜石流', 'Eruption': '火山爆發',
    'Koi Pond': '錦鯉池', 'Stone Bridge': '石橋', 'Zen Garden': '禪庭', 'Temple Path': '參道',
    'Candy Kingdom': '糖果王國', 'Maya Jungle': '馬雅文明',
    'Lollipop forests, a chocolate river and sugar bunkers': '棒棒糖森林、巧克力河和砂糖沙坑',
    'Rainforest, a sacred cenote, a ball court and step pyramids': '熱帶雨林、聖井、古球場和階梯金字塔',
    'Gumdrop Lane': '軟糖小徑', 'Chocolate River': '巧克力河', 'Sugar Rush': '糖分衝刺', 'Donut Isle': '甜甜圈島',
    'Sacred Cenote': '聖井', 'Serpent Stair': '羽蛇階梯', 'Ball Court': '古球場', 'Pyramid Road': '金字塔大道',

    // ---- big screen
    'WIND': '風', 'Calm': '無風',
    'Display opened in another window': '大螢幕已在其他視窗開啟', 'Reload this page to use it here': '重新整理此頁即可在這裡使用',
    '{name} is back': '{name} 回來了',
    '{name} left the game': '{name} 退出了對局', '{name} joined': '{name} 加入了', 'Everyone left the game': '玩家都離開了', 'Back in the lobby': '對局解散，回到大廳',
    'Close room {code}? {n} player(s) will be disconnected.': '要關閉房間 {code} 嗎？{n} 位玩家會被中斷連線。',
    'The host closed the room': '主持人已關閉房間',
    'Leave game': '退出對局', 'Leave this game? Your score will be removed.': '確定要退出這局嗎？你的成績會被移除。',
    'You left the game': '你已退出對局', 'The big screen closed this room': '大螢幕已關閉這個房間',
    "You're in!": '你已加入！',
    'You are the host. Pick a course, then start when everyone has joined.': '你是主持人。選好球場，等大家都加入後就開始。',
    'Course: {c} · waiting for the host…': '球場：{c}・等待主持人…',
    'Start Game': '開始遊戲', 'Hole {n} complete': '第 {n} 洞結束', 'Next hole starting soon…': '下一洞即將開始…',
    'Next Hole ▶': '下一洞 ▶', '🏆 {name} wins!': '🏆 {name} 獲勝！', 'Game over': '遊戲結束', 'Final standings': '最終排名',
    'Play {c} ▶': '再玩一次{c} ▶', 'Waiting for players…': '等待玩家…', '{names} stepped away': '{names} 暫時離開了',
    'Skip them this hole ▶': '這一洞跳過他們 ▶', 'Hole {n} · Par {p}': '第 {n} 洞・標準桿 {p}', 'Watch the ball!': '看球！',
    "{name}'s turn": '輪到 {name}', '{h} · You: holed out': '{h}・你：已進洞', '{h} · You: {s} strokes': '{h}・你：{s} 桿',
    'Their turn waits up to {s} s': '最多保留他的回合 {s} 秒',
    '{names} — reopen the controller to continue': '{names}：重新打開手機控制器即可繼續',
    'Stroke {n}': '第 {n} 桿', 'Lip out!': '擦洞而出！', 'Into the lava!': '掉進熔岩！', 'Into the chocolate!': '掉進巧克力！', 'Splash!': '落水！',
    'Out of bounds!': '出界！', '+1 penalty stroke': '罰 1 桿', 'Great shot!': '好球！', 'On the green': '上果嶺',
    'Bunker!': '進沙坑！', '{d} m left': '還剩 {d} 公尺', '{d} m to the pin': '距離旗桿 {d} 公尺',
    '{name} · {n} stroke': '{name}・{n} 桿', '{name} · {n} strokes': '{name}・{n} 桿',
    '{a} m · {b} m to the pin': '{a} 公尺・距離旗桿 {b} 公尺', '{h} — {d} m': '{h}：{d} 公尺', '{d} m': '{d} 公尺',
    'Picked up': '撿起球', 'Max {n} strokes': '上限 {n} 桿',
    ' (host)': '（主持人）',
    'Player {n}': '玩家 {n}', 'away': '暫時離開', '{name} · Stroke {n}': '{name}・第 {n} 桿',
    '▲ uphill {h} m': '▲ 上坡 {h} 公尺', '▼ downhill {h} m': '▼ 下坡 {h} 公尺', '{d} m to pin': '距離旗桿 {d} 公尺',
    'Lie: {s}': '球位：{s}', 'Gentle swing for short putts': '短推輕輕揮', 'Full swing ≈ {d} m': '全力揮桿約 {d} 公尺',
    'Final Scorecard': '最終計分卡', 'Next hole starting soon… (host can skip on their phone)': '下一洞即將開始…（主持人可以在手機上跳過）',
    'Hole': '洞', 'Total': '總計',
    '🎵 Connect Spotify': '🎵 連接 Spotify',
    '🔉 lowered': '🔉 已降低音量', '🔉 Music will be lowered during shots': '🔉 擊球時會降低音樂音量',
    '🔊 Music stays at full volume': '🔊 音樂維持原本音量',
    'Square – on line': '桿面方正・直線', 'Square – straight': '桿面方正・直球', 'Push': '右推', 'Pull': '左拉',
    'Fade': '小右曲', 'Draw': '小左曲', 'Slice': '右曲球', 'Hook': '左曲球',
    '← pull': '← 左拉', 'push →': '右推 →', '← slice': '← 曲球', '← hook': '← 曲球', 'hook →': '曲球 →', 'slice →': '曲球 →',

    // ---- phone
    'Connected!': '已連線！', 'Waiting for the display…': '等待大螢幕…', 'Waiting for the game to start': '等待遊戲開始',
    'Open the display page on the big screen': '請在大螢幕上打開遊戲畫面', 'Opened elsewhere': '已在其他地方開啟',
    'This controller was opened in another tab. Reload this page to use it here.': '這個控制器已在其他分頁開啟。重新整理此頁即可在這裡使用。',
    'Game is full': '人數已滿', 'Only {n} players can play at once.': '最多只能 {n} 人同時遊玩。',
    'disconnected': '已斷線', 'reconnecting…': '重新連線中…', 'Player': '玩家', 'Connecting…': '連線中…',
    'Strokes': '桿數', '±Par': '±標準桿', '{d} m to the hole': '距離球洞 {d} 公尺', 'max ~{m} m · pin {d} m': '最遠約 {m} 公尺・旗桿 {d} 公尺',
    'Touch mode': '觸控模式', '♪ Nothing playing': '♪ 沒有在播放音樂',
    'Motion sensors are not available on this device/page (HTTPS is required).': '這台裝置或這個頁面無法使用動作感測器（需要 HTTPS）。',
    'HOLD & SWING': '按住並揮桿', 'DRAG DOWN': '往下拖',
    'Hold the pad, draw the phone back gently, then stroke through.': '按住按鈕，把手機輕輕往後拉，再順勢推出去。',
    'Hold the pad with your thumb, grip the phone like a club, swing back and through.': '用拇指按住按鈕，像握球桿一樣握住手機，上桿後揮出去。',
    'Drag down to set power, then let go to swing. Drift sideways to hook/slice.': '往下拖決定力道，放開就揮桿。往左右偏可以打出曲球。',
    '✓ Grip OK – phone upright, top pointing down': '✓ 握法正確：手機直立，頂端朝下', '✓ Grip OK – phone upright': '✓ 握法正確：手機直立',
    '✓ Grip OK – phone held sideways': '✓ 握法正確：手機橫握', '⚠ Phone is flat – hold it upright like a club grip': '⚠ 手機平放了，請像握桿一樣直立握住',
    'Hold the phone like a club grip, pointing at the ball': '像握桿一樣握住手機，指向球',
    'short backswing': '上桿太短', 'lift the club higher (swing up and down, not sideways)': '球桿要舉高一點（上下揮，不要左右揮）',
    'on line': '直線', 'pushed right →': '往右推 →', '← pulled left': '← 往左拉', 'straight': '直球',
    'fade': '小右曲', 'draw': '小左曲', 'slice': '右曲球', 'hook': '左曲球',
    'Power {p}% · {side}': '力道 {p}%・{side}', ' · face {o} {d}°': '・桿面{o} {d}°', 'open': '開', 'closed': '關',
    ' — limited: {why}': '・力道受限：{why}',
    'Swing cancelled – keep holding the pad through the swing': '揮桿取消：揮桿過程中要一直按住按鈕',
    'Motion sensors unavailable – use the ◀ ▶ buttons': '無法使用動作感測器，請用 ◀ ▶ 按鈕',
    'Your phone is the club!': '你的手機就是球桿！', 'Your name': '你的名字', 'Join Game': '加入遊戲',
    'Settings': '設定', 'Previous': '上一首', 'Play/Pause': '播放／暫停', 'Next': '下一首', 'Lower music during shots': '擊球時降低音樂音量',
    '🧭 Hold & turn': '🧭 按住轉向', 'Control mode': '操作方式', 'Motion swing': '體感揮桿', 'Touch swipe': '觸控滑動',
    'Handedness': '慣用手', 'Right-handed': '右手', 'Left-handed': '左手', 'Swing sensitivity': '揮桿靈敏度',
    'Raise sensitivity if your full swings come out weak; lower it if gentle swings go too far.': '全力揮桿卻打不遠就調高靈敏度；輕輕揮卻打太遠就調低。',
    'Done': '完成', 'Language': '語言', 'Turn alerts': '輪到我時通知', 'On': '開', 'Off': '關',
    "Get a notification when it's your turn while you're in another app.": '在用其他 App 時，輪到你就會收到通知。',
    'On iPhone, add this page to your Home Screen first (Share → Add to Home Screen), then open it from there.': 'iPhone 要先把這個頁面加入主畫面（分享 → 加入主畫面），再從主畫面打開。',
    'Notifications are not supported in this browser.': '這個瀏覽器不支援通知。',
    'Notifications are blocked. Allow them for this site in your browser settings.': '通知被封鎖了，請到瀏覽器設定允許這個網站的通知。',

    // ---- whole HTML blocks (data-i18n="@key"), may contain markup
    '@secure': '這個頁面不是 HTTPS，所以動作感測器無法使用。你還是可以用觸控滑動來玩。',
    '@tip': '提示：請戴好腕帶或握緊手機，揮桿時小心，遠離旁人和電視！',
  };

  const KEY = 'golf.lang';
  const pick = (v) => (v && /^en/i.test(v) ? 'en' : v && /^zh/i.test(v) ? 'zh' : null);
  let lang = pick(new URLSearchParams(location.search).get('lang'));
  try { lang ||= pick(localStorage.getItem(KEY)); } catch {}
  lang ||= 'zh';

  // Templates with {placeholders}, matched against finished English text (longest literal part first).
  const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const PATS = Object.keys(ZH).filter(k => /\{\w+\}/.test(k)).map(k => {
    const names = [];
    const src = k.split(/(\{\w+\})/).map(p => {
      const m = /^\{(\w+)\}$/.exec(p);
      if (m) { names.push(m[1]); return '(.+?)'; }
      return esc(p);
    }).join('');
    return { k, re: new RegExp('^' + src + '$', 's'), names, lit: k.replace(/\{\w+\}/g, '').length };
  }).sort((a, b) => b.lit - a.lit);

  const fill = (s, v) => s.replace(/\{(\w+)\}/g, (m, n) => (n in v ? v[n] : m));

  /** t(template, vars): fill a template in the current language. t(text): translate finished English text. */
  function t(s, vars) {
    if (s == null) return s;
    s = String(s);
    if (vars) return fill(lang === 'zh' && ZH[s] != null ? ZH[s] : s, vars);
    if (lang !== 'zh' || !/[A-Za-z]/.test(s)) return s;
    if (ZH[s] != null) return ZH[s];
    for (const p of PATS) {
      const m = p.re.exec(s);
      if (!m) continue;
      const v = {};
      p.names.forEach((n, i) => { v[n] = t(m[i + 1]); });
      return fill(ZH[p.k], v);
    }
    return s;
  }

  // ---- static page text: captured in English once, re-applied on every language switch
  const nodes = [], blocks = [], attrs = [];
  const docTitle = document.title;
  function collect() {
    const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, {
      acceptNode: (n) => (/[A-Za-z]/.test(n.nodeValue) && !n.parentElement.closest('script,style,[data-i18n]')
        ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT),
    });
    for (let n; (n = walk.nextNode());) nodes.push({ n, en: n.nodeValue });
    for (const el of document.querySelectorAll('[data-i18n]')) blocks.push({ el, key: el.dataset.i18n, en: el.innerHTML });
    for (const a of ['placeholder', 'aria-label']) {
      for (const el of document.querySelectorAll(`[${a}]`)) attrs.push({ el, a, en: el.getAttribute(a) });
    }
  }
  function applyStatic() {
    document.documentElement.lang = lang === 'zh' ? 'zh-Hant' : 'en';
    document.title = docTitle;
    for (const x of nodes) {
      const m = /^(\s*)([\s\S]*?)(\s*)$/.exec(x.en);
      x.n.nodeValue = m[1] + t(m[2]) + m[3];
    }
    for (const x of blocks) x.el.innerHTML = lang === 'zh' && ZH[x.key] != null ? ZH[x.key] : x.en;
    for (const x of attrs) x.el.setAttribute(x.a, t(x.en));
  }
  function setLang(l) {
    lang = l === 'en' ? 'en' : 'zh';
    try { localStorage.setItem(KEY, lang); } catch {}
    applyStatic();
  }

  collect();
  applyStatic();
  window.I18N = { t, setLang, get lang() { return lang; } };
})();

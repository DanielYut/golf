// Language pack: Traditional Chinese (default) and English.
// Each page (big screen, every phone) picks its own language: ?lang=en|zh, else the saved choice.
// Source strings stay in English; t('Hole {n} · Par {p}', { n, p }) fills a template, and
// t(text) also translates finished English text (e.g. the state the display sends to phones)
// by matching it against the templates below.
(() => {
  const ZH = {
    // modes, rooms and remote viewers
    'Play': '遊玩', 'A round on the course with friends, here or anywhere': '和朋友打一輪球，在現場或各地都行',
    'Create a room': '創建房間', 'Scan the QR code here, or friends anywhere join with the room number': '現場掃 QR Code，或朋友在各地用房號加入',
    'Join a room': '加入房間', "Enter a friend's room number, or pick a game to watch": '輸入朋友的房號，或選一場對局觀戰',
    'Start practice': '開始練習',
    "Friend's room number": '朋友的房號', 'Join': '加入', 'Online now: {p} players · {r} rooms': '目前線上：{p} 位玩家 · {r} 個房間',
    'Room {code}': '房號 {code}', 'Room {code} not found': '找不到房號 {code}',
    "Watching a friend's game · players here can scan the QR code": '正在觀看朋友的遊戲・這裡的玩家可以掃 QR Code 加入',
    "The host's screen isn't connected": '主畫面還沒連線', 'Waiting for it…': '等待中…',
    'Room number': '房號',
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
    'Easy meadows to warm up on. Keep it out of the lake!': '輕鬆的草原球場，拿來暖身剛好，小心別打進湖裡',
    'Blazing desert: tee off from a mesa and hit an island green': '烈日沙漠，從高台往下開球，還要把球送上孤島果嶺',
    'Red maples everywhere, creeks across the fairway and a tee up on the mountain': '滿山楓紅，小溪橫過球道，還能站在山頂往下開球',
    'The sea wind pushes your ball around. The cliff hole takes nerve': '海風大到會把球吹著跑，海崖邊那洞最考驗膽量',
    'The lakes are frozen. Land on the ice and the ball slides a long way': '湖面都結冰了，球打上去會一路滑好遠',
    'Lava all around, a green in the crater, and the volcano can erupt: everyone +1 stroke': '到處都是熔岩，果嶺藏在火山口裡，火山還會爆發：全體罰 1 桿',
    'The volcano erupts!': '火山爆發了！', 'Everyone still on the hole: +1 stroke': '還在打這洞的人全部罰 1 桿', 'The volcano erupted!': '火山爆發了！',
    'Falling cherry blossoms, koi ponds and neatly raked sand': '櫻花飄落的庭園，有錦鯉池和耙得整整齊齊的沙地',
    'Every course back to back: all {n} holes': '所有球場一口氣打完，總共 {n} 洞', 'Three random holes, for a quick round': '隨機抽 3 洞，想快快打一場就選這個', 'Nine surprise holes from every course': '從所有球場隨機抽 9 洞，每洞都是驚喜',
    'Meadow Opener': '草原開場', 'Lake Hop': '跳湖', 'Long Winding': '蜿蜒長路', 'Sandy Short': '沙坑短洞',
    'Oasis Island': '綠洲島', 'Mesa Drop': '高台直落', 'Dry Wash': '乾河溝', 'Sidewinder': '蛇行彎道',
    'Punchbowl': '碗形果嶺', 'Twin Creeks': '雙溪', 'Summit': '山頂', 'Lakeside Bend': '湖畔彎道',
    'Pot Luck': '壺坑碰運氣', 'Sea Cliff': '海崖', 'Humps & Hollows': '丘與窪', 'Home Stretch': '最後衝刺',
    'Ice Rink': '溜冰場', 'Avalanche': '雪崩', 'Glacier Run': '冰河滑道', 'Snow Globe': '雪花球',
    'Lava Moat': '熔岩護城河', 'Caldera': '火山口', 'Obsidian Flow': '黑曜石流', 'Eruption': '火山爆發',
    'Koi Pond': '錦鯉池', 'Stone Bridge': '石橋', 'Zen Garden': '禪庭', 'Temple Path': '參道',
    'Candy Kingdom': '糖果王國', 'Maya Jungle': '馬雅文明',
    'All made of sweets: lollipop trees, a chocolate river, even sugar bunkers': '全是糖果做的：棒棒糖樹林、巧克力河，連沙坑都是砂糖',
    'Deep in the rainforest, past a sacred well and between the pyramids': '深入熱帶雨林，繞過神聖的天然井，在金字塔之間打球',
    'Gumdrop Lane': '軟糖小徑', 'Chocolate River': '巧克力河', 'Sugar Rush': '糖分衝刺', 'Donut Isle': '甜甜圈島',
    'Sacred Cenote': '聖井', 'Serpent Stair': '羽蛇階梯', 'Ball Court': '古球場', 'Pyramid Road': '金字塔大道',

    // ---- big screen
    'WIND': '風', 'Calm': '無風',
    // ---- weather
    'Weather': '天氣', 'Course': '球場', 'Random weather': '隨機天氣', 'Each hole brings its own weather': '每一洞的天氣都不一樣',
    'Sunny': '晴朗', 'Clear skies, the usual breeze': '晴空萬里，一般的微風',
    'Rain': '下雨', 'Wet turf: less bounce and roll, slower greens': '草地濕了：球落地彈得少、滾得短，果嶺也變慢',
    'Fog': '起霧', 'No aim line, and you can barely see the flag': '沒有揮桿指示線，旗桿也看不太清楚',
    'Gale': '狂風', 'Strong wind that shifts between shots': '強風，而且每一桿之間風向都會變',
    'Chaos': '渾沌', 'Gale, rain and lightning: the higher you raise the club, the likelier a strike (+1 stroke)': '狂風暴雨加打雷：球桿舉越高越容易被雷劈（罰一桿）',
    'You were struck by lightning!': '你被雷劈到了！',
    '{name} was struck by lightning!': '{name} 被雷劈到了！',
    // ---- balls
    'Your ball': '你的球', 'Standard ball': '標準球', 'No tricks, no surprises': '沒有特別效果，中規中矩',
    'Rocket ball': '火箭球', '+6% distance, but a miss curves 1.4 times as much': '距離 +6%，但揮歪時曲球會放大 1.4 倍',
    'Gyro ball': '陀螺球', 'Curves half as much, -4% distance': '曲球效果減半，距離 -4%',
    'Storm ball': '風暴球', 'Gale or chaos: wind -60%, +8% distance. Otherwise -5% distance': '狂風、渾沌時：風 -60%、距離 +8%；其他天氣距離 -5%',
    'Jungle ball': '雨林球', 'Rain or chaos: ignores wet turf, +5% distance. Otherwise -15% roll': '下雨、渾沌時：無視濕地、距離 +5%；其他天氣滾動 -15%',
    'Distance': '距離', 'Control': '控制', 'Wind resist': '抗風', 'Wet turf': '濕地',
    'Weather bonus: gale, chaos': '天氣加成：狂風、渾沌', 'Weather bonus: rain, chaos': '天氣加成：下雨、渾沌',
    'The host fixed the weather: a winning bet pays half': '（主持人指定了天氣，押對的加成只算一半）',
    'Display opened in another window': '大螢幕已在其他視窗開啟', 'Reload this page to use it here': '重新整理此頁即可在這裡使用',
    '{name} is back': '{name} 回來了',
    '{name} left the game': '{name} 退出了對局', '{name} joined': '{name} 加入了', 'Everyone left the game': '玩家都離開了', 'Back in the lobby': '對局解散，回到大廳',
    'Match over': '比賽結束', 'End match': '解散對局', 'Match ended': '對局已解散',
    'Highlights': '精彩重播',
    'Watch a game': '觀戰', 'Playing now · tap to watch': '正在打球 · 點一下觀戰', 'No one is playing right now': '目前沒有人在打球', 'In the lobby': '大廳等待中', 'Hole {n} of {m}': '第 {n}/{m} 洞', '{n} watching': '{n} 人觀戰',
    'Public: anyone can watch from the room list': '公開：大家可從房間列表觀戰', 'Private: watch only with the room number': '不公開：知道房號才能觀戰',
    'Practice Range': '練習場', 'Practise hitting and putting': '練習擊球和推桿', '{name} is practising (single player)': '{name} 正在練習（單人模式）',
    'Range or putting: pick on your phone': '擊球或推桿：在手機上選', 'Range': '擊球練習', 'Putting': '推桿練習', 'Practice': '練習項目',
    'Hit from a bay: distance and line': '從打擊位擊球：看距離和方向', 'Putts from 1.5 to 8 m': '1.5 到 8 公尺的推桿',
    'Range: {n} balls · longest {b} m': '擊球 {n} 顆・最遠 {b} 公尺', 'Putts holed {m}/{t}': '推進 {m}/{t}', 'No balls hit yet': '還沒打球',
    'In the hole!': '進洞！', 'Carry {c} m · {o} m left of the line': '飛行 {c} 公尺・偏左 {o} 公尺', 'Carry {c} m · {o} m right of the line': '飛行 {c} 公尺・偏右 {o} 公尺', 'Carry {c} m · dead straight': '飛行 {c} 公尺・筆直', 'dead straight': '筆直', '{o} m left of the line': '偏左 {o} 公尺', '{o} m right of the line': '偏右 {o} 公尺',
    'No penalty on the range': '練習場不罰桿', 'End practice': '結束練習', 'Putt length': '推桿距離',
    // the range's swing and ball-flight report
    'Last ball · {club}': '上一球分析 · {club}', 'tap for more': '點開看詳細', 'tap to fold': '點一下收起',
    'Carry {c} m · total {d} m · {side} · apex {h} m': '飛行 {c} 公尺 · 總距 {d} 公尺 · {side} · 最高 {h} 公尺',
    'on the line': '在中線上', '{d} m right': '偏右 {d} 公尺', '{d} m left': '偏左 {d} 公尺', 'Straight': '直球',
    'face square': '桿面方正', 'face {d}° right': '桿面朝右 {d}°', 'face {d}° left': '桿面朝左 {d}°', 'power {p}%': '力道 {p}%',
    'Tempo {r}:1 (back {b} s · down {d} s)': '節奏 {r}:1（上桿 {b} 秒 · 下桿 {d} 秒）', 'hands {v} m/s': '手速 {v} m/s', 'tempo {r}:1': '節奏 {r}:1',
    'This session: {n} balls · average {side} · spread ±{w} m · {p}% straight': '本次 {n} 球 · 平均{side} · 散布 ±{w} 公尺 · 直球 {p}%',
    'Over-swung: stay within 100% for a straighter ball': '用力過猛：力道控制在 100% 以內，球會更直',
    'Face {d}° right at impact: let the forearms turn over through the ball': '擊球時桿面朝右 {d}°：下桿時讓前臂自然翻轉，把桿面轉正',
    'Face {d}° left at impact: hold the release a little longer, face square through the ball': '擊球時桿面朝左 {d}°：手腕晚一點翻轉，讓桿面方正通過擊球點',
    'Quick backswing (tempo {r}:1): take it back slower, about 3:1': '上桿太快（節奏 {r}:1）：上桿放慢，理想約 3:1',
    'Hesitant downswing (tempo {r}:1): swing through without stopping, about 3:1': '下桿不夠果斷（節奏 {r}:1）：頂點別停頓，一氣呵成，理想約 3:1',
    'Square face, but off the line: check your aim and stance before the swing': '桿面方正但偏離中線：揮桿前檢查瞄準方向和站姿',
    'Good ball: keep that rhythm': '好球！保持這個節奏',
    'most balls finish right of the line': '多數球偏右', 'most balls finish left of the line': '多數球偏左',
    'the line varies a lot: the same swing every time': '方向不穩定：每次用一樣的揮桿', 'Tap the green where you want to putt from · lighter is higher': '點果嶺選擇推桿位置 · 顏色越淺越高', 'Ball': '球', 'Wind': '風', 'Random': '隨機', 'Putts of the length you set': '推你設定的距離', 'End practice?': '要結束練習嗎？', 'Practice over': '練習結束', 'max ~{m} m': '最遠約 {m} 公尺', 'Map': '小地圖', 'Close map': '關閉地圖', 'Watch the big screen': '請看大螢幕', 'Skip highlights ▶': '跳過精彩重播 ▶', 'Skip': '跳過', 'Hole {n}': '第 {n} 洞',
    'End this match? Everyone goes back to the lobby.': '要解散這場對局嗎？所有人會回到大廳。', 'Pick your ball and play again': '回到大廳：換顆球再來一場',
    'Final standings · back to the lobby soon': '最終排名・稍後回到大廳', 'Back to the lobby ▶': '回到大廳 ▶',
    'Close room {code}? {n} player(s) will be disconnected.': '要關閉房間 {code} 嗎？{n} 位玩家會被中斷連線。',
    'Leave game': '退出對局', 'Leave this game? Your score will be removed.': '確定要退出這局嗎？你的成績會被移除。',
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
    'Player {n}': '玩家{n}', 'away': '暫時離開', '{name} · Stroke {n}': '{name}・第 {n} 桿',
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
    'swing your arms, not just the wrists': '手臂要一起揮，不能只甩手腕',
    'on line': '直線', 'pushed right →': '往右推 →', '← pulled left': '← 往左拉', 'straight': '直球',
    'Power {p}% · {side}': '力道 {p}%・{side}', ' · face {o} {d}°': '・桿面{o} {d}°', ' · hands {v} m/s': '・手速 {v} m/s', 'open': '開', 'closed': '關',
    ' — limited: {why}': '・力道受限：{why}',
    'Swing cancelled – keep holding the pad through the swing': '揮桿取消：揮桿過程中要一直按住按鈕',
    'Motion sensors unavailable – use the ◀ ▶ buttons': '無法使用動作感測器，請用 ◀ ▶ 按鈕',
    'Pocket Swing Golf': '掌中風聲', 'Pocket Swing Golf – Controller': '掌中風聲 – 手機', 'Your phone is the club': '你的手機就是球桿', 'Your name': '你的名字', 'Join Game': '加入遊戲',
    'Settings': '設定', 'Previous': '上一首', 'Play/Pause': '播放／暫停', 'Next': '下一首', 'Lower music during shots': '擊球時降低音樂音量',
    'HOLD & TURN to aim': '按住・轉身瞄準', 'Control mode': '操作方式', 'Motion swing': '體感揮桿', 'Touch swipe': '觸控滑動',
    'Swing sensitivity': '揮桿靈敏度',
    'Raise sensitivity if your full swings come out weak; lower it if gentle swings go too far.': '全力揮桿卻打不遠就調高靈敏度；輕輕揮卻打太遠就調低。',
    'Done': '完成', 'Language': '語言', 'Cancel': '取消', 'OK': '確定', 'Room': '房號', 'Change': '更換', 'Scan': '掃描', 'Close room': '關閉房間', 'Leave': '離開',
    'Point the camera at the QR code on the big screen': '把相機對準大螢幕上的 QR Code',
    'Could not open the camera. Allow camera access, or type the room number.': '無法開啟相機。請允許使用相機，或直接輸入房號。',
    'Could not load the scanner. Type the room number instead.': '無法載入掃描功能，請直接輸入房號。',

    // ---- whole HTML blocks (data-i18n="@key"), may contain markup
    '@secure': '這個頁面不是 HTTPS，所以動作感測器無法使用。你還是可以用觸控滑動來玩。',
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
    document.title = t(docTitle);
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
  /** A curving shot's name. The English golf words go by the player's hand - a fade or a slice curves away
   *  from their body: right for a right-hander, left for a left-hander - the Chinese ones by which way it curves. */
  function curve(right, big, lefty) {
    const away = lang === 'zh' ? right : right !== lefty;
    return t(away ? (big ? 'Slice' : 'Fade') : (big ? 'Hook' : 'Draw'));
  }

  /** The range's swing and ball-flight report, the same on the phone and the big screen: a = the last ball,
   *  s = this session. Returns { head, flight, swing, tip, sum } (swing: only for a motion swing). */
  function swingReport(a, s) {
    if (!a) return null;
    const side = Math.abs(a.side) < 1 ? t('on the line') : t(a.side > 0 ? '{d} m right' : '{d} m left', { d: Math.round(Math.abs(a.side)) });
    const shape = Math.abs(a.curve) < 0.1 ? t('Straight') : curve(a.curve > 0, Math.abs(a.curve) >= 0.64, a.lefty);
    const face = Math.abs(a.face) < 2 ? t('face square') : t(a.face > 0 ? 'face {d}° right' : 'face {d}° left', { d: Math.round(Math.abs(a.face)) });
    const r = {
      head: t('Last ball · {club}', { club: t(a.club) }),
      flight: t('Carry {c} m · total {d} m · {side} · apex {h} m', { c: a.carry, d: a.total, side, h: a.apex }),
      shape: `${shape} · ${face} · ${t('power {p}%', { p: a.power })}`,
      swing: a.tempo ? t('Tempo {r}:1 (back {b} s · down {d} s)', { r: a.tempo.toFixed(1), b: (a.bk / 1000).toFixed(2), d: (a.dn / 1000).toFixed(2) })
        + (a.hands ? ' · ' + t('hands {v} m/s', { v: a.hands.toFixed(1) }) : '') : '',
      tip: t(a.tip[0], a.tip[1]),
      sum: '',
    };
    if (s?.n > 1) {
      r.sum = t('This session: {n} balls · average {side} · spread ±{w} m · {p}% straight', {
        n: s.n, side: Math.abs(s.side) < 1 ? t('on the line') : t(s.side > 0 ? '{d} m right' : '{d} m left', { d: Math.round(Math.abs(s.side)) }),
        w: Math.round(s.spread), p: s.straight });
      if (s.tempo) r.sum += ' · ' + t('tempo {r}:1', { r: s.tempo.toFixed(1) });
      if (s.tip) r.sum += ' — ' + t(s.tip);
    }
    return r;
  }

  window.I18N = { t, curve, swingReport, setLang, get lang() { return lang; } };
})();

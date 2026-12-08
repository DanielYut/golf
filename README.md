# Pocket Swing Golf

**繁體中文** | [English](README.en.md)

在大螢幕上玩的派對高爾夫，每位玩家的**手機就是球桿**。
電腦或電視顯示 3D 球場，玩家掃 QR Code 加入，像揮球桿一樣揮動手機，由陀螺儀量出揮桿。

![揮桿中：大螢幕即時顯示擊球面角度](docs/screenshots/swing.png)

<table>
<tr>
<td><img src="docs/screenshots/putting.png" alt="推桿：格線與箭頭顯示果嶺坡度"></td>
<td width="200"><img src="docs/screenshots/phone.png" alt="手機控制器" width="190"></td>
</tr>
</table>

![七座球場、七種風格](docs/screenshots/courses.png)

## 執行

```bash
pip install -r requirements.txt
python server.py            # 加上 --no-browser 就不會自動開啟大螢幕畫面
```

1. 大螢幕畫面在 `http://localhost:8000/`，投到電視或大螢幕上。
2. 手機必須連**同一個 Wi-Fi**，掃 QR Code（或打開主控台印出的 `https://<你的IP>:8443/play`）。
3. 手機會跳出憑證警告，因為伺服器用的是自己產生的自簽憑證。
   Android 按「進階 → 繼續前往」，iPhone 按「顯示詳細資訊 → 造訪此網站」。
   動作感測器只能在 HTTPS 下使用，所以這一步省不掉。
4. 第一個加入的玩家是主持人，按 **Start Game** 開始。

手機連不上的話，請在 Windows 防火牆允許 Python 使用私人網路（連接埠 8000 和 8443）。

## 玩法

- **體感模式（預設）**：用大拇指按住大按鈕，像握球桿一樣握住手機。
  往後揮再往前揮，「球桿」回到擊球位置的那一刻就會擊球，當下的揮桿速度決定力道。
  擊球時扭轉手腕會打出左曲球或右曲球。超過 100% 力道會多一點距離，但球會亂飛。
- 要打出全力必須是真正的高爾夫揮桿，上桿幅度會限制力道上限：
  要把「球桿」舉到大約水平，上桿也要夠大。橫向平揮（像桌球或棒球）和只甩手腕都會被限制，手機會告訴你原因。
- 畫面上的球員會即時跟著你的手機動作，上桿時就看得到自己的姿勢。
- 左曲和右曲由**擊球瞬間的擊球面角度**決定，也就是從瞄球開始手機繞著「桿身」轉了多少。
  擊球面打開 → 右曲（Slice），關閉 → 左曲（Hook）。左撇子請在 ⚙ 裡設定。
  按住揮桿區時，大螢幕上的**擊球面角度表**會即時顯示角度：
  綠色是正，黃色是小幅彎（Fade/Draw），紅色是大幅彎（Slice/Hook）。
  擊球後角度表會停在結果上一下，讓你練習故意打彎球繞過樹。
- **推桿**沒有側旋，所以擊球面改成決定**出球方向**：
  擊球面每開或關 1°，球就往右推或往左拉約 0.6°（最多 5°）。推桿時要保持擊球面方正。
- 瞄準按鈕下方的握桿提示會告訴你手機拿得對不對（要直立，像握桿一樣）。
- **🧭 Hold & turn**：按住這個按鈕，左右轉動身體或手機來瞄準。
- **觸控模式**（備用，電腦瀏覽器也能用）：在按鈕上往下拖決定力道，放開就擊球。拖的時候往旁邊偏會讓球轉彎。
- ◀ ▶ 用來瞄準，‹ › 用來換球桿。每一桿都會自動選好球桿。
- 手機的 ⚙ 可以調整靈敏度。全力揮桿卻打不遠的話，把它調高。
- 離洞最遠的玩家先打。掉進水裡或出界罰 1 桿，並回到上一桿的位置重打。每洞最多 10 桿。

## Spotify（選用，需要 Premium）

遊戲可以顯示 Spotify 正在播放的歌曲，並在每次擊球時把音樂調小。
主持人的手機會有 ⏮ ⏯ ⏭ 按鈕。音樂從你平常的 Spotify App（電腦、手機或喇叭）播放，遊戲只負責控制。

一次性設定：
1. 到 https://developer.spotify.com/dashboard 登入，按 **Create app**。
   - 名稱和說明隨便填。
   - **Redirect URI**：`http://127.0.0.1:8000/spotify/callback`。必須一字不差，是 `127.0.0.1`，不是 `localhost`。
   - 勾選 **Web API**，然後儲存。
2. 把 App 的 **Client ID** 貼進 `spotify.json`，取代 `PASTE_YOUR_CLIENT_ID_HERE`。
   不需要 client secret。
3. 如果登入用的 Spotify 帳號不是建立 App 的那個，要在 App 的 **User Management** 加入該帳號。
   開發模式的 App 只有名單上的使用者能用。
4. 重新啟動 `python server.py`，在大廳按 **🎵 Connect Spotify** 並同意授權。
5. 在 Spotify App 開始播放音樂。

登入資料存在 `.spotify_token.json`，請勿外流，刪掉它就等於登出。
有些裝置不允許遠端調整音量。如果自動降音量出現錯誤，主持人可以按 🔉 把它關掉。

## 檔案

| 檔案 | 用途 |
|---|---|
| `server.py` | aiohttp 伺服器：提供網頁、產生 HTTPS 憑證和 QR Code、轉送 WebSocket 訊息 |
| `spotify.py` | Spotify 登入（PKCE）、目前播放、播放/暫停/切歌、自動降低音量 |
| `static/display.html/.js` | 大螢幕遊戲：three.js 繪圖、回合邏輯、鏡頭、計分卡 |
| `static/controller.html/.js` | 手機介面與揮桿偵測 |
| `static/course.js` | 球洞配置、球桿、地面與球的物理（共用，可在 Node 中測試） |
| `static/i18n.js` | 語言包：繁體中文翻譯與切換（大螢幕和手機共用） |
| `static/vendor/` | three.js r170 與它官方的後製特效模組（`addons/`） |

## 球場

主持人在大廳用手機選球場（在結束畫面按 **Play again** 之前也能再選一次）：

| 球場 | 風格 | 球洞 |
|---|---|---|
| Greenfield Park | 草原 | Meadow Opener（4）、Lake Hop（3）、Long Winding（5）、Sandy Short（3） |
| Sun Mesa | 沙漠：沒有長草區，改成荒地，有棕櫚樹和仙人掌 | Oasis Island（3，島嶼果嶺）、Mesa Drop（4，發球台在高台上）、Dry Wash（4，球道中間有一條沙溝）、Sidewinder（5，S 型彎道加綠洲池塘） |
| Maple Ridge | 秋天森林／高山 | Punchbowl（4，果嶺在窪地裡）、Twin Creeks（4，要越過兩條小溪）、Summit（3，發球台比果嶺高約 20 公尺）、Lakeside Bend（5，可以越過湖面抄近路） |
| Gale Coast | 海濱林克斯：樹很少、地面起伏、深壺型沙坑、風 ×1.8 | Pot Luck（4）、Sea Cliff（3，果嶺旁就是大海）、Humps & Hollows（4）、Home Stretch（5，果嶺前有一條小溪） |
| Frost Peak | 冬天：雪地、積雪的松樹、結冰的湖面是**冰**（可以打，球會滑） | Ice Rink（3）、Avalanche（4，陡下坡的狗腿洞）、Glacier Run（5，冰湖捷徑）、Snow Globe（3，被雪堆圍住的高起果嶺） |
| Ember Isle | 火山：黑沙、**熔岩**障礙（跟水一樣：罰 1 桿重打）、地平線上有一座火山 | Lava Moat（3，島嶼果嶺）、Caldera（4，果嶺在火山口裡，有熔岩河）、Obsidian Flow（4，繞過熔岩湖的狗腿洞）、Eruption（5，上坡越過兩條熔岩流） |
| Sakura Garden | 櫻花、錦鯉池、耙紋沙地、微風 | Koi Pond（3）、Stone Bridge（4，要越過溪流）、Zen Garden（3，到處都是沙）、Temple Path（5，上坡打到雙層果嶺） |
| Grand Tour | | 全部 28 洞 |
| Quick 3 / Random 9 | | 從所有球場隨機選 3 或 9 洞 |

## 球洞地圖

每一洞的小地圖（發球台在下、果嶺在上）：

<table>
<tr><th colspan="4">Greenfield Park</th></tr>
<tr>
<td align="center"><img src="docs/minimaps/hole01.png" width="150" alt="Meadow Opener"><br><b>1. Meadow Opener</b><br>4 桿</td>
<td align="center"><img src="docs/minimaps/hole02.png" width="150" alt="Lake Hop"><br><b>2. Lake Hop</b><br>3 桿</td>
<td align="center"><img src="docs/minimaps/hole03.png" width="150" alt="Long Winding"><br><b>3. Long Winding</b><br>5 桿</td>
<td align="center"><img src="docs/minimaps/hole04.png" width="150" alt="Sandy Short"><br><b>4. Sandy Short</b><br>3 桿</td>
</tr>
<tr><th colspan="4">Sun Mesa</th></tr>
<tr>
<td align="center"><img src="docs/minimaps/hole05.png" width="150" alt="Oasis Island"><br><b>5. Oasis Island</b><br>3 桿</td>
<td align="center"><img src="docs/minimaps/hole06.png" width="150" alt="Mesa Drop"><br><b>6. Mesa Drop</b><br>4 桿</td>
<td align="center"><img src="docs/minimaps/hole07.png" width="150" alt="Dry Wash"><br><b>7. Dry Wash</b><br>4 桿</td>
<td align="center"><img src="docs/minimaps/hole08.png" width="150" alt="Sidewinder"><br><b>8. Sidewinder</b><br>5 桿</td>
</tr>
<tr><th colspan="4">Maple Ridge</th></tr>
<tr>
<td align="center"><img src="docs/minimaps/hole09.png" width="150" alt="Punchbowl"><br><b>9. Punchbowl</b><br>4 桿</td>
<td align="center"><img src="docs/minimaps/hole10.png" width="150" alt="Twin Creeks"><br><b>10. Twin Creeks</b><br>4 桿</td>
<td align="center"><img src="docs/minimaps/hole11.png" width="150" alt="Summit"><br><b>11. Summit</b><br>3 桿</td>
<td align="center"><img src="docs/minimaps/hole12.png" width="150" alt="Lakeside Bend"><br><b>12. Lakeside Bend</b><br>5 桿</td>
</tr>
<tr><th colspan="4">Gale Coast</th></tr>
<tr>
<td align="center"><img src="docs/minimaps/hole13.png" width="150" alt="Pot Luck"><br><b>13. Pot Luck</b><br>4 桿</td>
<td align="center"><img src="docs/minimaps/hole14.png" width="150" alt="Sea Cliff"><br><b>14. Sea Cliff</b><br>3 桿</td>
<td align="center"><img src="docs/minimaps/hole15.png" width="150" alt="Humps & Hollows"><br><b>15. Humps &amp; Hollows</b><br>4 桿</td>
<td align="center"><img src="docs/minimaps/hole16.png" width="150" alt="Home Stretch"><br><b>16. Home Stretch</b><br>5 桿</td>
</tr>
<tr><th colspan="4">Frost Peak</th></tr>
<tr>
<td align="center"><img src="docs/minimaps/hole17.png" width="150" alt="Ice Rink"><br><b>17. Ice Rink</b><br>3 桿</td>
<td align="center"><img src="docs/minimaps/hole18.png" width="150" alt="Avalanche"><br><b>18. Avalanche</b><br>4 桿</td>
<td align="center"><img src="docs/minimaps/hole19.png" width="150" alt="Glacier Run"><br><b>19. Glacier Run</b><br>5 桿</td>
<td align="center"><img src="docs/minimaps/hole20.png" width="150" alt="Snow Globe"><br><b>20. Snow Globe</b><br>3 桿</td>
</tr>
<tr><th colspan="4">Ember Isle</th></tr>
<tr>
<td align="center"><img src="docs/minimaps/hole21.png" width="150" alt="Lava Moat"><br><b>21. Lava Moat</b><br>3 桿</td>
<td align="center"><img src="docs/minimaps/hole22.png" width="150" alt="Caldera"><br><b>22. Caldera</b><br>4 桿</td>
<td align="center"><img src="docs/minimaps/hole23.png" width="150" alt="Obsidian Flow"><br><b>23. Obsidian Flow</b><br>4 桿</td>
<td align="center"><img src="docs/minimaps/hole24.png" width="150" alt="Eruption"><br><b>24. Eruption</b><br>5 桿</td>
</tr>
<tr><th colspan="4">Sakura Garden</th></tr>
<tr>
<td align="center"><img src="docs/minimaps/hole25.png" width="150" alt="Koi Pond"><br><b>25. Koi Pond</b><br>3 桿</td>
<td align="center"><img src="docs/minimaps/hole26.png" width="150" alt="Stone Bridge"><br><b>26. Stone Bridge</b><br>4 桿</td>
<td align="center"><img src="docs/minimaps/hole27.png" width="150" alt="Zen Garden"><br><b>27. Zen Garden</b><br>3 桿</td>
<td align="center"><img src="docs/minimaps/hole28.png" width="150" alt="Temple Path"><br><b>28. Temple Path</b><br>5 桿</td>
</tr>
</table>

## 球場特色

- **地形**：起伏的丘陵、上下坡球洞、墊高的發球台、凹進地面的沙坑和低窪的水池。
  畫面上會顯示旗桿比你高或低多少（▲ 上坡 / ▼ 下坡）。
- **果嶺**是墊高並帶有坡度的，有些還有分層。推桿時會出現格線和箭頭顯示坡度。
  箭頭指向下坡方向：藍色是緩坡，黃色是中等，紅色是陡坡。推出去的球會順著坡度轉彎。
- **看得見的風**：蒲公英種子、落葉、雪花、花瓣、沙塵或火星（依球場風格）會隨風飄動，看它們的速度和方向就知道風勢。
- **鏡頭**：發球時從低處追著球，球過了最高點後拉高到落點上方。
  球快要進洞（一桿進洞、老鷹、切球進洞、長推進洞）或差一點進洞時，最後 3 秒會切到洞口的慢動作特寫，配上心跳聲。
- **特效與觀眾**：擊球光圈、草皮／沙／水／熔岩飛濺、落點距離標籤、全力揮桿的慢動作、觀眾反應。
- **果嶺邊緣**：每個果嶺周圍有一圈 2.5 公尺的短草，球能平順地滾上滾下（也可以在上面推桿）。
- **球洞**是真的洞。慢的球會掉進去，太快的球可能會從洞緣彈出去。
- **狗腿洞與 S 型彎道**：大部分的 4 桿洞和 5 桿洞都會轉彎（約 30°～55°），彎道內側是種滿樹的界外，不能直接抄近路。
  每一桿的預設瞄準點會沿著球道繞過彎角：果嶺打得到、路線又不會穿過樹林時才直接瞄旗桿，
  否則瞄準打得到的最遠球道點，並自動選一支不會衝過彎角的球桿；落點也會避開水和熔岩。
- **畫面**：有雲的天空、太陽光暈、天空反射（水面、球、球桿會反射天空）、會動的水面波紋與岸邊浪花、流動的熔岩、Bloom 光暈與色彩調整；
  戲劇特寫時背景會模糊（景深）。樹會隨風搖擺。
  **高畫質**另外加上：GPU 即時生成的 3D 草葉（長草區茂密、球道短草、隨風擺動、球會陷進草裡）、環境光遮蔽（GTAO）、
  電影感 ACES 色調、4096 高解析陰影、地表細節與起伏光影、遠景空氣感、色調分離與底片顆粒。
  電腦跑不動時，在大螢幕按 **G** 切換「高／低」畫質（會記住），或在網址加 `?gfx=low`。
- **語言**：預設繁體中文。大螢幕按 **L** 切換中文／English，手機在「設定 → 語言」各自選擇（網址也可以加 `?lang=en`）。
- **障礙物與多條路線**：32 種、共 220 個障礙物，每洞 6～11 個（風車、乳牛、熱氣球、沙漠石拱門、燈塔、廢墟、冰屋、冰晶、滑雪纜車、
  火山、間歇泉、五重塔、鳥居、竹林……），
  球打到會彈開。大部分球洞都有兩條以上的走法：分岔球道、切彎捷徑、繞遠路的安全路線，或是從鳥居中間滾過去。
- **小地圖**在右下角，顯示球洞、每位玩家的球、你的瞄準方向、預測落點和球的即時路徑。

## 新增球洞

在 `static/course.js` 的 `HOLES` 加一筆資料。每筆資料設定發球台、旗桿、中心線 `path`、
球道區段、果嶺圓形、沙坑 `[x, z, 半徑]` 和水池橢圓。樹木會依 `seed` 自動擺放。
選用的 `terrain` 設定包括：丘陵高度（`amp`）、果嶺比發球台高多少（`rise`）、果嶺高度（`greenLift`）、
果嶺坡度（`greenSlope`，例如 `[0.02, 0]` 是 2%）、果嶺分層（`tier`）、沙坑深度（`bunkerDepth`）、
發球台高度（`teeLift`）和丘陵大小（`waveScale`，小於 1 會更崎嶇）。
水池橢圓可以有小島：`{ c, rx, rz, isle: { c: [x, z], r } }`，也可以設定 `kind: 'ice'` 或 `kind: 'lava'`。
`theme` 可設為 `desert`、`autumn`、`alpine`、`links`、`winter`、`volcano` 或 `sakura`（見 `THEMES`），
再把球洞加進 `COURSES` 的某個項目，才能在大廳選到。
球洞先沿 +z 方向畫成大致直線，再用 `bend: [{ s, deg }]` 把它彎起來：沿中心線 `s` 公尺之後的所有東西
（球道、沙坑、水池與小島、果嶺、旗桿）都會繞那一點轉 `deg` 度（正數往 +x 轉），可以設多個做成 S 型。
有彎的球洞，長草區寬度會從 38 公尺縮成 32 公尺（可用 `roughW` 自訂），讓彎角內側變成界外。距離單位是公尺。

障礙物和多條路線都用 `[s, off]` 擺放：`s` 是沿中心線離發球台幾公尺，`off` 是往旁邊偏幾公尺（正數 = 球員的左邊）。
它們會在彎曲之後才計算位置，所以放在彎角的東西永遠在彎角上。

- `props: [{ k: 'windmill', s: 150, off: 0, size: 1, yaw: 0 }]`：障礙物，有真的碰撞（球會彈開），
  種類有 `rock`、`boulder`、`butte`（沙漠石柱）、`wall`（石牆）、`windmill`、`barn`、`cabin`、`lighthouse`、
  `igloo`、`snowman`、`volcano`、`spire`（黑曜石尖柱）、`pagoda`（五重塔）、`torii`（鳥居，球可以從中間滾過去）、`lantern`（石燈籠）、
  `hay`（乾草捆）、`cow`、`scarecrow`、`balloon`（熱氣球，浮在約 20 公尺高，只有高球會打到）、`arch`（沙漠石拱門，可以穿過去）、
  `saguaro`（巨柱仙人掌）、`cairn`（石堆）、`pumpkins`、`logpile`、`boat`、`ruins`（石柱遺跡）、`crystal`（冰晶）、`skilift`（滑雪纜車）、
  `geyser`（間歇泉，大約每 10 秒噴發一次）、`lavarock`（發光熔岩石）、`bamboo`（竹林）、`bell`（鐘樓）。
  碰撞形狀定義在 `PROP_KINDS`。
- `routes: [{ pts: [[s, off], ...], fw: 16 }]`：另一條球道（周圍會長出長草區），用來做分岔球道、切彎捷徑、繞路。
  自動瞄準會從所有路線裡挑最遠、最安全的落點，也會避開打不過去的障礙物。

不開始遊戲也能預覽球洞：打開 `http://localhost:8000/?preview=5&view=tee`
（`view` 可以是 `tee`、`green` 或 `orbit`；加上 `&fx=1` 會重複播放擊球和落地特效）。
這個頁面不會連到遊戲，所以不會取代你正在用的大螢幕畫面。

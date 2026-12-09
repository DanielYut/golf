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

![八座球場、八種風格](docs/screenshots/courses.png)

## 執行

```bash
pip install -r requirements.txt
python server.py            # 加上 --no-browser 就不會自動開啟大螢幕畫面
```

1. 大螢幕畫面在 `http://localhost:8000/`，投到電視或大螢幕上，選 **本地一起玩**。
2. 手機必須連**同一個 Wi-Fi**，掃 QR Code（或打開主控台印出的 `https://<你的IP>:8443/play`）。
3. 手機會跳出憑證警告，因為伺服器用的是自己產生的自簽憑證。
   Android 按「進階 → 繼續前往」，iPhone 按「顯示詳細資訊 → 造訪此網站」。
   動作感測器只能在 HTTPS 下使用，所以這一步省不掉。
4. 第一個加入的玩家是主持人，在手機上按 **開始遊戲**。

手機連不上的話，請在 Windows 防火牆允許 Python 使用私人網路（連接埠 8000 和 8443）。

### 部署到 Render（帶出門玩）

專案裡有 `render.yaml`。在 Render 按 **New → Blueprint**，選這個 GitHub 儲存庫就會自動部署。
雲端版用 Render 的 HTTPS 網址，所以手機不用連同一個 Wi-Fi，也不會跳出憑證警告。
打開網址先選模式：

- **本地一起玩**：大家在同一個地方看同一個螢幕，用手機掃 QR Code 加入。
- **線上連線**：開一個房間，畫面上會顯示 4 位數房號。在其他地方的朋友：
  - 電腦或平板打開同一個網址，在「朋友的房號」輸入房號，就會看到同一場遊戲（觀戰畫面，可以開很多個）。
  - 手機打開 `網址/play`，輸入房號和名字加入；也可以掃觀戰畫面上的 QR Code。

每個大螢幕都會開自己的房間，不同群組可以同時玩，不會互相干擾。
主畫面負責整場遊戲，觀戰畫面會收到每一桿的資料、自己算出一樣的球路，所以畫面很順。
伺服器重新啟動（例如重新部署）時，畫面和手機會自動重新連線，每個人都會回到自己的球和成績。
大廳左上角的 ← 會回到首頁並關閉房間（手機和觀戰畫面會收到通知）。手機在「設定 → 退出對局」可以中途離開；
對局中所有玩家都退出就會自動解散、回到大廳（全部斷線 3 分鐘也一樣）。
平板或手機當觀戰畫面時會自動降低解析度與幀率，比較不會發熱。
手機、主畫面和觀戰畫面之間會盡量用 WebRTC 直接連線，揮桿資料不經過伺服器，延遲更低；網路不允許直連時會自動改走伺服器。
大螢幕會依顯示卡效能自動調整渲染解析度，盡量維持每秒 60 幀。

**裝成 App**：手機打開 `網址/play` 可以「加入主畫面」（Android 的 Chrome 會跳出「安裝」；iPhone 用 Safari 的 分享 → 加入主畫面），
之後從桌面圖示打開就是全螢幕。大螢幕的首頁 `/` 也能安裝成全螢幕。每次打開都是最新版，不用重新安裝。

**輪到我時通知**：玩家切到別的 App 或關掉螢幕時，輪到他就會收到推播，點通知會直接回到遊戲。
第一次加入會詢問通知權限，之後可以在 ⚙ 設定裡開關。Android 和電腦的瀏覽器都能用；iPhone 要先加入主畫面（iOS 16.4 以上）。
推播用的金鑰放在環境變數 `VAPID_PRIVATE_KEY`（`render.yaml` 會自動產生），重新部署後通知照常運作。

- 雲端版沒有 Spotify（Spotify 只能在本機登入）。
- 免費方案閒置約 15 分鐘會休眠，下次打開要等大約一分鐘。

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
- **🧭 按住轉向**：按住這個按鈕，左右轉動身體或手機來瞄準。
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
4. 重新啟動 `python server.py`，在大廳按 **🎵 連接 Spotify** 並同意授權。
5. 在 Spotify App 開始播放音樂。

登入資料存在 `.spotify_token.json`，請勿外流，刪掉它就等於登出。
有些裝置不允許遠端調整音量。如果自動降音量出現錯誤，主持人可以按 🔉 把它關掉。

## 檔案

| 檔案 | 用途 |
|---|---|
| `server.py` | aiohttp 伺服器：提供網頁、產生 HTTPS 憑證和 QR Code、轉送 WebSocket 訊息 |
| `push.py` | 推播通知（Web Push 加密與 VAPID 簽章），輪到玩家時通知他 |
| `spotify.py` | Spotify 登入（PKCE）、目前播放、播放/暫停/切歌、自動降低音量 |
| `static/display.html/.js` | 大螢幕遊戲：three.js 繪圖、回合邏輯、鏡頭、計分卡 |
| `static/controller.html/.js` | 手機介面與揮桿偵測 |
| `static/course.js` | 球洞配置、球桿、地面與球的物理（共用，可在 Node 中測試） |
| `static/i18n.js` | 語言包：繁體中文翻譯與切換（大螢幕和手機共用） |
| `static/vendor/` | three.js r170（官方壓縮版） |
| `static/sw.js`、`manifest-*.json`、`icons/` | 安裝成 App（PWA）、推播通知、離線提示 |
| `tests/` | 端對端測試：真的開伺服器、大螢幕、觀戰畫面和手機（無頭 Chrome）來玩 |

### 測試

```bash
python tests/run_tests.py            # 全部（約 4 分鐘）
python tests/run_tests.py rooms      # 只跑某幾項：rooms isolation restart leave smooth power push
```

需要 Chrome（或用 `CHROME=<路徑>` 指定）。每項測試會在空的連接埠自己開伺服器，結束後清掉暫存檔。
涵蓋：觀戰畫面逐桿同步與直連、房間互相隔離、伺服器重啟後身分不互換、退出與解散、揮桿中不編譯著色器、換洞不卡頓、幀率上限與手機感測器只在自己回合開啟、輪到切到別的 App 的玩家時真的送出推播（需要網路）。

## 球場

主持人在大廳用手機選球場（打完後在結束畫面按 **再玩一次** 之前也能重新選）：

| 球場 | 風格 | 球洞 |
|---|---|---|
| 綠野公園 | 草原 | 草原開場（4）、跳湖（3）、蜿蜒長路（5）、沙坑短洞（3） |
| 烈日高台 | 沙漠：沒有長草區，改成荒地，有棕櫚樹和仙人掌 | 綠洲島（3，島嶼果嶺）、高台直落（4，發球台在高台上）、乾河溝（4，球道中間有一條沙溝）、蛇行彎道（5，S 型彎道加綠洲池塘） |
| 楓葉山脊 | 秋天森林／高山 | 碗形果嶺（4，果嶺在窪地裡）、雙溪（4，要越過兩條小溪）、山頂（3，發球台比果嶺高約 20 公尺）、湖畔彎道（5，可以越過湖面抄近路） |
| 疾風海岸 | 海濱林克斯：樹很少、地面起伏、深壺型沙坑、風 ×1.8 | 壺坑碰運氣（4）、海崖（3，果嶺旁就是大海）、丘與窪（4）、最後衝刺（5，果嶺前有一條小溪） |
| 霜雪峰 | 冬天：雪地、積雪的松樹、結冰的湖面是**冰**（可以打，球會滑） | 溜冰場（3）、雪崩（4，陡下坡的狗腿洞）、冰河滑道（5，冰湖捷徑）、雪花球（3，被雪堆圍住的高起果嶺） |
| 餘燼島 | 火山：黑沙、**熔岩**障礙（跟水一樣：罰 1 桿重打）、地平線上有一座火山 | 熔岩護城河（3，島嶼果嶺）、火山口（4，果嶺在火山口裡，有熔岩河）、黑曜石流（4，繞過熔岩湖的狗腿洞）、火山爆發（5，上坡越過兩條熔岩流） |
| 櫻花庭園 | 櫻花、錦鯉池、耙紋沙地、微風 | 錦鯉池（3）、石橋（4，要越過溪流）、禪庭（3，到處都是沙）、參道（5，上坡打到雙層果嶺） |
| 糖果王國 | 糖果：薄荷綠球道、粉紅糖霜長草區、砂糖沙坑，水都是**巧克力**，樹是棒棒糖和棉花糖 | 軟糖小徑（4，從拐杖糖拱門下穿過，可以越過薑餅屋切彎）、巧克力河（3，穿過甜甜圈飛越巧克力河）、糖分衝刺（5，巧克力片和蛋糕把中段分成兩條路）、甜甜圈島（3，巧克力湖中的島嶼果嶺） |
| 馬雅文明 | 熱帶雨林：棕櫚樹、湛藍的聖井、地平線上的金字塔 | 聖井（3，穿過石拱門越過圓形聖井）、羽蛇階梯（4，金字塔擋在彎角內側）、古球場（4，落點在古球場的兩道牆之間）、金字塔大道（5，越過叢林河流，金字塔就在果嶺旁） |
| 全場巡禮 | | 全部 36 洞 |
| 快速 3 洞／隨機 9 洞 | | 從所有球場隨機選 3 或 9 洞 |

## 球洞地圖

每一洞的小地圖（發球台在下、果嶺在上）：

<table>
<tr><th colspan="4">綠野公園</th></tr>
<tr>
<td align="center"><img src="docs/minimaps/hole01.png" width="150" alt="草原開場"><br><b>1. 草原開場</b><br>4 桿</td>
<td align="center"><img src="docs/minimaps/hole02.png" width="150" alt="跳湖"><br><b>2. 跳湖</b><br>3 桿</td>
<td align="center"><img src="docs/minimaps/hole03.png" width="150" alt="蜿蜒長路"><br><b>3. 蜿蜒長路</b><br>5 桿</td>
<td align="center"><img src="docs/minimaps/hole04.png" width="150" alt="沙坑短洞"><br><b>4. 沙坑短洞</b><br>3 桿</td>
</tr>
<tr><th colspan="4">烈日高台</th></tr>
<tr>
<td align="center"><img src="docs/minimaps/hole05.png" width="150" alt="綠洲島"><br><b>5. 綠洲島</b><br>3 桿</td>
<td align="center"><img src="docs/minimaps/hole06.png" width="150" alt="高台直落"><br><b>6. 高台直落</b><br>4 桿</td>
<td align="center"><img src="docs/minimaps/hole07.png" width="150" alt="乾河溝"><br><b>7. 乾河溝</b><br>4 桿</td>
<td align="center"><img src="docs/minimaps/hole08.png" width="150" alt="蛇行彎道"><br><b>8. 蛇行彎道</b><br>5 桿</td>
</tr>
<tr><th colspan="4">楓葉山脊</th></tr>
<tr>
<td align="center"><img src="docs/minimaps/hole09.png" width="150" alt="碗形果嶺"><br><b>9. 碗形果嶺</b><br>4 桿</td>
<td align="center"><img src="docs/minimaps/hole10.png" width="150" alt="雙溪"><br><b>10. 雙溪</b><br>4 桿</td>
<td align="center"><img src="docs/minimaps/hole11.png" width="150" alt="山頂"><br><b>11. 山頂</b><br>3 桿</td>
<td align="center"><img src="docs/minimaps/hole12.png" width="150" alt="湖畔彎道"><br><b>12. 湖畔彎道</b><br>5 桿</td>
</tr>
<tr><th colspan="4">疾風海岸</th></tr>
<tr>
<td align="center"><img src="docs/minimaps/hole13.png" width="150" alt="壺坑碰運氣"><br><b>13. 壺坑碰運氣</b><br>4 桿</td>
<td align="center"><img src="docs/minimaps/hole14.png" width="150" alt="海崖"><br><b>14. 海崖</b><br>3 桿</td>
<td align="center"><img src="docs/minimaps/hole15.png" width="150" alt="丘與窪"><br><b>15. 丘與窪</b><br>4 桿</td>
<td align="center"><img src="docs/minimaps/hole16.png" width="150" alt="最後衝刺"><br><b>16. 最後衝刺</b><br>5 桿</td>
</tr>
<tr><th colspan="4">霜雪峰</th></tr>
<tr>
<td align="center"><img src="docs/minimaps/hole17.png" width="150" alt="溜冰場"><br><b>17. 溜冰場</b><br>3 桿</td>
<td align="center"><img src="docs/minimaps/hole18.png" width="150" alt="雪崩"><br><b>18. 雪崩</b><br>4 桿</td>
<td align="center"><img src="docs/minimaps/hole19.png" width="150" alt="冰河滑道"><br><b>19. 冰河滑道</b><br>5 桿</td>
<td align="center"><img src="docs/minimaps/hole20.png" width="150" alt="雪花球"><br><b>20. 雪花球</b><br>3 桿</td>
</tr>
<tr><th colspan="4">餘燼島</th></tr>
<tr>
<td align="center"><img src="docs/minimaps/hole21.png" width="150" alt="熔岩護城河"><br><b>21. 熔岩護城河</b><br>3 桿</td>
<td align="center"><img src="docs/minimaps/hole22.png" width="150" alt="火山口"><br><b>22. 火山口</b><br>4 桿</td>
<td align="center"><img src="docs/minimaps/hole23.png" width="150" alt="黑曜石流"><br><b>23. 黑曜石流</b><br>4 桿</td>
<td align="center"><img src="docs/minimaps/hole24.png" width="150" alt="火山爆發"><br><b>24. 火山爆發</b><br>5 桿</td>
</tr>
<tr><th colspan="4">櫻花庭園</th></tr>
<tr>
<td align="center"><img src="docs/minimaps/hole25.png" width="150" alt="錦鯉池"><br><b>25. 錦鯉池</b><br>3 桿</td>
<td align="center"><img src="docs/minimaps/hole26.png" width="150" alt="石橋"><br><b>26. 石橋</b><br>4 桿</td>
<td align="center"><img src="docs/minimaps/hole27.png" width="150" alt="禪庭"><br><b>27. 禪庭</b><br>3 桿</td>
<td align="center"><img src="docs/minimaps/hole28.png" width="150" alt="參道"><br><b>28. 參道</b><br>5 桿</td>
</tr>
<tr><th colspan="4">糖果王國</th></tr>
<tr>
<td align="center"><img src="docs/minimaps/hole29.png" width="150" alt="軟糖小徑"><br><b>29. 軟糖小徑</b><br>4 桿</td>
<td align="center"><img src="docs/minimaps/hole30.png" width="150" alt="巧克力河"><br><b>30. 巧克力河</b><br>3 桿</td>
<td align="center"><img src="docs/minimaps/hole31.png" width="150" alt="糖分衝刺"><br><b>31. 糖分衝刺</b><br>5 桿</td>
<td align="center"><img src="docs/minimaps/hole32.png" width="150" alt="甜甜圈島"><br><b>32. 甜甜圈島</b><br>3 桿</td>
</tr>
<tr><th colspan="4">馬雅文明</th></tr>
<tr>
<td align="center"><img src="docs/minimaps/hole33.png" width="150" alt="聖井"><br><b>33. 聖井</b><br>3 桿</td>
<td align="center"><img src="docs/minimaps/hole34.png" width="150" alt="羽蛇階梯"><br><b>34. 羽蛇階梯</b><br>4 桿</td>
<td align="center"><img src="docs/minimaps/hole35.png" width="150" alt="古球場"><br><b>35. 古球場</b><br>4 桿</td>
<td align="center"><img src="docs/minimaps/hole36.png" width="150" alt="金字塔大道"><br><b>36. 金字塔大道</b><br>5 桿</td>
</tr>
</table>

## 球場特色

- **地形**：起伏的丘陵、上下坡球洞、墊高的發球台、凹進地面的沙坑和低窪的水池。
  畫面上會顯示旗桿比你高或低多少（▲ 上坡 / ▼ 下坡）。
- **果嶺**是墊高並帶有坡度的，有些還有分層。推桿時會出現格線和箭頭顯示坡度。
  箭頭指向下坡方向：藍色是緩坡，黃色是中等，紅色是陡坡。推出去的球會順著坡度轉彎。
- **看得見的風**：蒲公英種子、落葉、雪花、花瓣、沙塵、火星、彩色糖粒或蝴蝶（依球場風格）會隨風飄動，看它們的速度和方向就知道風勢。
- **鏡頭**：發球時從低處追著球，球過了最高點後拉高到落點上方。
  球快要進洞（一桿進洞、老鷹、切球進洞、長推進洞）或差一點進洞時，最後 3 秒會切到洞口的慢動作特寫，配上心跳聲。
- **特效與觀眾**：擊球光圈、草皮／沙／水／熔岩飛濺、落點距離標籤、全力揮桿的慢動作、觀眾反應。
- **果嶺邊緣**：每個果嶺周圍有一圈 2.5 公尺的短草，球能平順地滾上滾下（也可以在上面推桿）。
- **球洞**是真的洞。慢的球會掉進去，太快的球可能會從洞緣彈出去。
- **狗腿洞與 S 型彎道**：大部分的 4 桿洞和 5 桿洞都會轉彎（約 30°～55°），彎道內側是種滿樹的界外，不能直接抄近路。
  每一桿的預設瞄準點會沿著球道繞過彎角：果嶺打得到、路線又不會穿過樹林時才直接瞄旗桿，
  否則瞄準打得到的最遠球道點，並自動選一支不會衝過彎角的球桿；落點也會避開水和熔岩。
- **畫面**：有雲的天空、太陽光暈、天空反射（水面、球、球桿會反射天空）、會動的水面波紋與岸邊浪花、流動的熔岩；
  樹會隨風搖擺。只有一種畫質，以流暢為優先，解析度會依電腦效能自動調整。
- **語言**：預設繁體中文。大螢幕按 **L** 切換中文／English，手機在「設定 → 語言」各自選擇（網址也可以加 `?lang=en`）。
- **障礙物與多條路線**：54 種、共 294 個障礙物，每洞 6～11 個（風車、乳牛、熱氣球、沙漠石拱門、燈塔、廢墟、冰屋、冰晶、滑雪纜車、
  火山、間歇泉、五重塔、鳥居、竹林、棒棒糖、甜甜圈、薑餅屋、金字塔、古球場、羽蛇神頭像……），
  球打到會彈開。大部分球洞都有兩條以上的走法：分岔球道、切彎捷徑、繞遠路的安全路線，或是從鳥居中間滾過去、從甜甜圈中間飛過去。
- **小地圖**在右下角，顯示球洞、每位玩家的球、你的瞄準方向、預測落點和球的即時路徑。

## 新增球洞

在 `static/course.js` 的 `HOLES` 加一筆資料。每筆資料設定發球台、旗桿、中心線 `path`、
球道區段、果嶺圓形、沙坑 `[x, z, 半徑]` 和水池橢圓。樹木會依 `seed` 自動擺放。
選用的 `terrain` 設定包括：丘陵高度（`amp`）、果嶺比發球台高多少（`rise`）、果嶺高度（`greenLift`）、
果嶺坡度（`greenSlope`，例如 `[0.02, 0]` 是 2%）、果嶺分層（`tier`）、沙坑深度（`bunkerDepth`）、
發球台高度（`teeLift`）和丘陵大小（`waveScale`，小於 1 會更崎嶇）。
水池橢圓可以有小島：`{ c, rx, rz, isle: { c: [x, z], r } }`，也可以設定 `kind: 'ice'` 或 `kind: 'lava'`。
`theme` 可設為 `desert`、`autumn`、`alpine`、`links`、`winter`、`volcano`、`sakura`、`candy`（水會變成巧克力）或 `maya`（見 `THEMES`），
再把球洞加進 `COURSES` 的某個項目，才能在大廳選到；名稱要顯示中文的話，在 `static/i18n.js` 加上它的翻譯。
球洞先沿 +z 方向畫成大致直線，再用 `bend: [{ s, deg }]` 把它彎起來：沿中心線 `s` 公尺之後的所有東西
（球道、沙坑、水池與小島、果嶺、旗桿）都會繞那一點轉 `deg` 度（正數往 +x 轉），可以設多個做成 S 型。
有彎的球洞，長草區寬度會從 38 公尺縮成 32 公尺（可用 `roughW` 自訂），讓彎角內側變成界外。距離單位是公尺。

障礙物和多條路線都用 `[s, off]` 擺放：`s` 是沿中心線離發球台幾公尺，`off` 是往旁邊偏幾公尺（正數 = 球員的左邊）。
它們會在彎曲之後才計算位置，所以放在彎角的東西永遠在彎角上。

- `props: [{ k: 'windmill', s: 150, off: 0, size: 1, yaw: 0 }]`：障礙物，有真的碰撞（球會彈開），
  種類有 `rock`（石頭）、`boulder`（巨石）、`butte`（沙漠石柱）、`wall`（石牆）、`windmill`（風車）、`barn`（穀倉）、`cabin`（小木屋）、`lighthouse`（燈塔）、
  `igloo`（冰屋）、`snowman`（雪人）、`volcano`（火山）、`spire`（黑曜石尖柱）、`pagoda`（五重塔）、`torii`（鳥居，球可以從中間滾過去）、`lantern`（石燈籠）、
  `hay`（乾草捆）、`cow`（乳牛）、`scarecrow`（稻草人）、`balloon`（熱氣球，浮在約 20 公尺高，只有高球會打到）、`arch`（沙漠石拱門，可以穿過去）、
  `saguaro`（巨柱仙人掌）、`cairn`（石堆）、`pumpkins`（南瓜）、`logpile`（木柴堆）、`boat`（小船）、`ruins`（石柱遺跡）、`crystal`（冰晶）、`skilift`（滑雪纜車）、
  `geyser`（間歇泉，大約每 10 秒噴發一次）、`lavarock`（發光熔岩石）、`bamboo`（竹林）、`bell`（鐘樓）；
  糖果：`lollipop`（會轉的大棒棒糖）、`candycane`（拐杖糖拱門，球可以從下面滾過去）、`gumdrop`（軟糖）、`cupcake`（杯子蛋糕）、
  `donut`（立起來的甜甜圈，球可以從中間的洞飛過去）、`gingerhouse`（薑餅屋）、`icecream`（甜筒）、`cake`（三層蛋糕，蠟燭會閃）、
  `cookie`（巧克力豆餅乾）、`jellybeans`（雷根糖堆）、`chocobar`（巧克力片）、`macaron`（馬卡龍塔）；
  馬雅：`pyramid`（階梯金字塔）、`shrine`（小神廟）、`stela`（刻有文字的石碑）、`ballcourt`（古球場，可以從兩道牆中間打過去）、
  `serpent`（羽蛇神頭像）、`sunstone`（太陽曆石）、`jaguar`（美洲豹雕像）、`mayaarch`（石拱門，可以穿過去）、`brazier`（火盆）、`macaw`（金剛鸚鵡）。
  碰撞形狀定義在 `PROP_KINDS`。
- `routes: [{ pts: [[s, off], ...], fw: 16 }]`：另一條球道（周圍會長出長草區），用來做分岔球道、切彎捷徑、繞路。
  自動瞄準會從所有路線裡挑最遠、最安全的落點，也會避開打不過去的障礙物。

不開始遊戲也能預覽球洞：打開 `http://localhost:8000/?preview=5&view=tee`
（`view` 可以是 `tee`、`green` 或 `orbit`；加上 `&fx=1` 會重複播放擊球和落地特效）。
這個頁面不會連到遊戲，所以不會取代你正在用的大螢幕畫面。

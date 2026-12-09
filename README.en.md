# Pocket Swing Golf

[繁體中文](README.md) | **English**

A party golf game for a big screen where each player's **phone is the golf club**.
The PC/TV shows a 3D course, and players scan a QR code to join. They swing their
phone like a club, and the gyroscope measures the swing.

![Mid-swing: the big screen shows the clubface angle live](docs/screenshots/en/swing.png)

<table>
<tr>
<td><img src="docs/screenshots/en/putting.png" alt="Putting: the grid and arrows show the green's slope"></td>
<td width="200"><img src="docs/screenshots/en/phone.png" alt="Phone controller" width="190"></td>
</tr>
</table>

![Eight courses, eight themes](docs/screenshots/en/courses.png)

## Run

```bash
pip install -r requirements.txt
python server.py            # add --no-browser to skip opening the display
```

1. The display opens at `http://localhost:8000/`. Put it on the TV or a big monitor and choose **Play together here**.
2. Phones must be on the **same Wi-Fi**. Scan the QR code (or open the `https://<your-ip>:8443/play` URL printed in the console).
3. Phones show a certificate warning, because the server makes its own self-signed
   certificate. Tap *Advanced → Proceed* (Android) or *Show Details → visit this website* (iPhone).
   Motion sensors only work over HTTPS, so this step is needed.
4. The first player to join is the host and taps **Start Game**.

If phones can't connect, allow Python through the Windows Firewall on private networks (ports 8000 and 8443).

### Deploy to Render (play anywhere)

The repo includes `render.yaml`. In Render choose **New → Blueprint** and pick this GitHub repo.
The cloud version uses Render's HTTPS URL, so phones don't need the same Wi-Fi and there is no certificate warning.
Open the URL and pick a mode:

- **Play together here**: everyone watches one screen and joins by scanning its QR code.
- **Play online**: opens a room with a 4-digit room number. Friends somewhere else:
  - open the same URL on a computer or tablet and enter the number under *Friend's room number* to watch the same game (as many screens as you like);
  - open `<url>/play` on their phone and enter the room number and their name, or scan the QR code on their screen.

Every big screen opens its own room, so different groups can play at the same time.
The host screen runs the game; viewer screens get every shot and fly the ball with the same physics, so they stay smooth.
If the server restarts (for example on a redeploy), screens and phones reconnect by themselves, and everyone gets their own ball and score back.
The ← in the lobby goes back to the start screen and closes the room (phones and viewer screens are told). Phones can quit mid-game under
Settings → Leave game; when every player has left, the game disbands back to the lobby (also after 3 minutes with everyone disconnected).
Tablets and phones used as a viewer screen lower their resolution and frame rate to stay cool.
Phones, the host screen and viewer screens connect directly over WebRTC when they can, so swings skip the server; if the network blocks that, they fall back to the server.
The big screen adjusts its render resolution to the GPU to hold about 60 fps.

**Install as an app**: on a phone, open `<url>/play` and add it to the home screen (Chrome on Android offers *Install*; on iPhone use
Safari's Share → Add to Home Screen); it then opens full screen from its icon. The big screen's `/` installs full screen too.
Every launch runs the latest version, so there's nothing to reinstall.

**Turn alerts**: a player who switched to another app or turned the screen off gets a push notification when it's their turn;
tapping it goes straight back to the game. The first join asks for permission; switch it under ⚙ Settings. Works in Android and
desktop browsers; iPhone needs the home-screen app (iOS 16.4+). The push key lives in the `VAPID_PRIVATE_KEY` environment variable
(`render.yaml` generates one), so alerts keep working across redeploys.

- No Spotify in the cloud version (Spotify login only works locally).
- On the free plan the service sleeps after about 15 minutes idle, and the next visit takes about a minute to wake it.

## How to play

- **Motion mode (default):** hold the big pad with your thumb and grip the phone like a club.
  Swing back, then swing through. The shot fires when the "club" comes back through
  the address position. Swing speed at that moment sets the power. Twisting your
  wrists through impact hooks or slices the ball. Swinging over 100% adds a little
  distance but makes the shot wild.
- Full power needs a real golf swing: the backswing caps the power. You have to raise the
  "club" to about horizontal and make a big enough backswing. Flat sideways swings (table-tennis or
  baseball style) and short wrist flicks are limited, and the phone tells you why.
- The golfer on screen copies your phone live, so you can see your backswing as you make it.
- Slice/hook comes from the **clubface angle at impact**: how far you've rotated the phone
  about the "shaft" since address. Open face → slice, closed → hook (set Left-handed in ⚙ if needed).
  While you hold the swing pad, a **face meter** on the big screen shows your clubface live
  (green = square, yellow = fade/draw, red = slice/hook). After the shot it holds the result for a moment,
  so you can learn to shape shots around trees on purpose.
- **Putting** has no sidespin, so the putter face steers the **start line** instead: each degree open or
  closed pushes or pulls the putt about 0.6° (up to 5°). Keep the face square through the stroke.
- The grip check under the aim buttons tells you if the phone is held correctly (upright, like a grip).
- **🧭 Hold & turn**: hold this button and turn your body/phone left or right to aim.
- **Touch mode** (fallback, also works on a desktop browser): drag down on the pad to set
  power, then let go. Drifting sideways while dragging curves the ball.
- The ◀ ▶ buttons aim, and ‹ › change the club. The club is picked automatically each turn.
- Sensitivity can be set with ⚙ on the phone. Turn it up if full swings come out weak.
- The player farthest from the hole plays next. Water and out of bounds cost +1 stroke and you replay from the previous spot. Each hole is capped at 10 strokes.

## Spotify (optional, Premium required)

The game can show what's playing on Spotify and lower the music during each shot. The host's
phone gets ⏮ ⏯ ⏭ buttons. Music plays from your normal Spotify app (PC, phone or speaker), and the
game only controls it.

One-time setup:
1. Go to https://developer.spotify.com/dashboard, log in, and click **Create app**.
   - Any name and description.
   - **Redirect URI**: `http://127.0.0.1:8000/spotify/callback`. It must be exactly this: `127.0.0.1`, not `localhost`.
   - Tick **Web API**, then save.
2. Copy the app's **Client ID** into `spotify.json`, replacing `PASTE_YOUR_CLIENT_ID_HERE`.
   No client secret is needed.
3. If you'll log in with a Spotify account that isn't the one that created the app, add that account under
   the app's **User Management**. Apps in development mode only work for listed users.
4. Restart `python server.py`, then click **🎵 Connect Spotify** in the lobby and approve.
5. Start some music in the Spotify app.

Login is saved in `.spotify_token.json`. Keep it private, and delete it to log out.
Some devices don't allow remote volume control. If auto-lowering shows an error, the host can turn it off with 🔉.

## Files

| File | Purpose |
|---|---|
| `server.py` | aiohttp server: serves pages, makes the HTTPS cert and QR code, relays WebSocket messages |
| `push.py` | Push notifications (Web Push encryption and VAPID signing): tells a player it's their turn |
| `spotify.py` | Spotify login (PKCE), now-playing, play/pause/skip and auto-lowering the volume |
| `static/display.html/.js` | Big-screen game: three.js rendering, turn logic, camera, scorecard |
| `static/controller.html/.js` | Phone UI and swing detection |
| `static/course.js` | Hole layouts, clubs, surfaces and ball physics (shared, testable in Node) |
| `static/i18n.js` | Language pack: Traditional Chinese strings and switching (shared by display and phones) |
| `static/vendor/` | three.js r170 (official minified build) |
| `static/sw.js`, `manifest-*.json`, `icons/` | Install as an app (PWA), push notifications, offline notice |
| `tests/` | End-to-end tests: a real server, big screen, viewer screen and phones in headless Chrome |

### Tests

```bash
python tests/run_tests.py            # everything (about 4 minutes)
python tests/run_tests.py rooms      # just some: rooms isolation restart leave smooth power push
```

Needs Chrome (or `CHROME=<path>`). Each test starts its own server on a free port and removes its temporary files.
Covers: viewer screens in sync shot by shot over the direct link, rooms kept apart, identities kept across a server
restart, leaving and disbanding, no shader compiles mid-swing, no stall on hole changes, frame-rate caps, phone
sensors running only on the player's own turn, and a real push reaching a player who switched apps when their turn comes
(needs internet).

## Courses

The host picks a course on their phone in the lobby (and again on the final screen before **Play again**):

| Course | Theme | Holes |
|---|---|---|
| Greenfield Park | Meadow | Meadow Opener (4), Lake Hop (3), Long Winding (5), Sandy Short (3) |
| Sun Mesa | Desert: waste areas instead of rough, palms and cacti | Oasis Island (3, island green), Mesa Drop (4, tee high on a mesa), Dry Wash (4, a sandy wash across the fairway), Sidewinder (5, S-bend with an oasis pond) |
| Maple Ridge | Autumn woods / alpine | Punchbowl (4, green in a hollow), Twin Creeks (4, two creeks to cross), Summit (3, tee ~20 m above the green), Lakeside Bend (5, cut the corner over the lake) |
| Gale Coast | Links: few trees, humpy ground, deep pot bunkers, wind ×1.8 | Pot Luck (4), Sea Cliff (3, the sea beside the green), Humps & Hollows (4), Home Stretch (5, a burn in front of the green) |
| Frost Peak | Winter: snow, snow-capped pines, frozen lakes are **ice** (playable, the ball skids) | Ice Rink (3), Avalanche (4, steep downhill dogleg), Glacier Run (5, ice-lake shortcut), Snow Globe (3, raised green ringed by snow drifts) |
| Ember Isle | Volcano: black sand, **lava** hazards (like water: +1 and replay), a volcano on the horizon | Lava Moat (3, island green), Caldera (4, green in a crater, lava river), Obsidian Flow (4, dogleg round a lava lake), Eruption (5, uphill over two lava streams) |
| Sakura Garden | Cherry blossoms, koi ponds, raked sand, light wind | Koi Pond (3), Stone Bridge (4, stream crossing), Zen Garden (3, sand everywhere), Temple Path (5, uphill to a two-tier green) |
| Candy Kingdom | Candy: mint fairways, pink frosting rough, sugar bunkers, lollipop and candy-floss trees, and the water is **chocolate** | Gumdrop Lane (4, under a candy-cane arch, cut the corner past the gingerbread house), Chocolate River (3, through a donut and over the river), Sugar Rush (5, a chocolate bar and a cake split the middle into twin lanes), Donut Isle (3, island green in a chocolate lake) |
| Maya Jungle | Rainforest: palms, turquoise cenotes, pyramids on the horizon | Sacred Cenote (3, through a stone arch over a round cenote), Serpent Stair (4, a pyramid fills the inside of the corner), Ball Court (4, the landing zone runs between the walls of an ancient ball court), Pyramid Road (5, across a jungle river to a green beside the great pyramid) |
| Grand Tour | | All 36 holes |
| Quick 3 / Random 9 | | 3 or 9 random holes from every course |

## Hole maps

The minimap of every hole (tee at the bottom, green at the top):

<table>
<tr><th colspan="4">Greenfield Park</th></tr>
<tr>
<td align="center"><img src="docs/minimaps/hole01.png" width="150" alt="Meadow Opener"><br><b>1. Meadow Opener</b><br>Par 4</td>
<td align="center"><img src="docs/minimaps/hole02.png" width="150" alt="Lake Hop"><br><b>2. Lake Hop</b><br>Par 3</td>
<td align="center"><img src="docs/minimaps/hole03.png" width="150" alt="Long Winding"><br><b>3. Long Winding</b><br>Par 5</td>
<td align="center"><img src="docs/minimaps/hole04.png" width="150" alt="Sandy Short"><br><b>4. Sandy Short</b><br>Par 3</td>
</tr>
<tr><th colspan="4">Sun Mesa</th></tr>
<tr>
<td align="center"><img src="docs/minimaps/hole05.png" width="150" alt="Oasis Island"><br><b>5. Oasis Island</b><br>Par 3</td>
<td align="center"><img src="docs/minimaps/hole06.png" width="150" alt="Mesa Drop"><br><b>6. Mesa Drop</b><br>Par 4</td>
<td align="center"><img src="docs/minimaps/hole07.png" width="150" alt="Dry Wash"><br><b>7. Dry Wash</b><br>Par 4</td>
<td align="center"><img src="docs/minimaps/hole08.png" width="150" alt="Sidewinder"><br><b>8. Sidewinder</b><br>Par 5</td>
</tr>
<tr><th colspan="4">Maple Ridge</th></tr>
<tr>
<td align="center"><img src="docs/minimaps/hole09.png" width="150" alt="Punchbowl"><br><b>9. Punchbowl</b><br>Par 4</td>
<td align="center"><img src="docs/minimaps/hole10.png" width="150" alt="Twin Creeks"><br><b>10. Twin Creeks</b><br>Par 4</td>
<td align="center"><img src="docs/minimaps/hole11.png" width="150" alt="Summit"><br><b>11. Summit</b><br>Par 3</td>
<td align="center"><img src="docs/minimaps/hole12.png" width="150" alt="Lakeside Bend"><br><b>12. Lakeside Bend</b><br>Par 5</td>
</tr>
<tr><th colspan="4">Gale Coast</th></tr>
<tr>
<td align="center"><img src="docs/minimaps/hole13.png" width="150" alt="Pot Luck"><br><b>13. Pot Luck</b><br>Par 4</td>
<td align="center"><img src="docs/minimaps/hole14.png" width="150" alt="Sea Cliff"><br><b>14. Sea Cliff</b><br>Par 3</td>
<td align="center"><img src="docs/minimaps/hole15.png" width="150" alt="Humps & Hollows"><br><b>15. Humps &amp; Hollows</b><br>Par 4</td>
<td align="center"><img src="docs/minimaps/hole16.png" width="150" alt="Home Stretch"><br><b>16. Home Stretch</b><br>Par 5</td>
</tr>
<tr><th colspan="4">Frost Peak</th></tr>
<tr>
<td align="center"><img src="docs/minimaps/hole17.png" width="150" alt="Ice Rink"><br><b>17. Ice Rink</b><br>Par 3</td>
<td align="center"><img src="docs/minimaps/hole18.png" width="150" alt="Avalanche"><br><b>18. Avalanche</b><br>Par 4</td>
<td align="center"><img src="docs/minimaps/hole19.png" width="150" alt="Glacier Run"><br><b>19. Glacier Run</b><br>Par 5</td>
<td align="center"><img src="docs/minimaps/hole20.png" width="150" alt="Snow Globe"><br><b>20. Snow Globe</b><br>Par 3</td>
</tr>
<tr><th colspan="4">Ember Isle</th></tr>
<tr>
<td align="center"><img src="docs/minimaps/hole21.png" width="150" alt="Lava Moat"><br><b>21. Lava Moat</b><br>Par 3</td>
<td align="center"><img src="docs/minimaps/hole22.png" width="150" alt="Caldera"><br><b>22. Caldera</b><br>Par 4</td>
<td align="center"><img src="docs/minimaps/hole23.png" width="150" alt="Obsidian Flow"><br><b>23. Obsidian Flow</b><br>Par 4</td>
<td align="center"><img src="docs/minimaps/hole24.png" width="150" alt="Eruption"><br><b>24. Eruption</b><br>Par 5</td>
</tr>
<tr><th colspan="4">Sakura Garden</th></tr>
<tr>
<td align="center"><img src="docs/minimaps/hole25.png" width="150" alt="Koi Pond"><br><b>25. Koi Pond</b><br>Par 3</td>
<td align="center"><img src="docs/minimaps/hole26.png" width="150" alt="Stone Bridge"><br><b>26. Stone Bridge</b><br>Par 4</td>
<td align="center"><img src="docs/minimaps/hole27.png" width="150" alt="Zen Garden"><br><b>27. Zen Garden</b><br>Par 3</td>
<td align="center"><img src="docs/minimaps/hole28.png" width="150" alt="Temple Path"><br><b>28. Temple Path</b><br>Par 5</td>
</tr>
<tr><th colspan="4">Candy Kingdom</th></tr>
<tr>
<td align="center"><img src="docs/minimaps/hole29.png" width="150" alt="Gumdrop Lane"><br><b>29. Gumdrop Lane</b><br>Par 4</td>
<td align="center"><img src="docs/minimaps/hole30.png" width="150" alt="Chocolate River"><br><b>30. Chocolate River</b><br>Par 3</td>
<td align="center"><img src="docs/minimaps/hole31.png" width="150" alt="Sugar Rush"><br><b>31. Sugar Rush</b><br>Par 5</td>
<td align="center"><img src="docs/minimaps/hole32.png" width="150" alt="Donut Isle"><br><b>32. Donut Isle</b><br>Par 3</td>
</tr>
<tr><th colspan="4">Maya Jungle</th></tr>
<tr>
<td align="center"><img src="docs/minimaps/hole33.png" width="150" alt="Sacred Cenote"><br><b>33. Sacred Cenote</b><br>Par 3</td>
<td align="center"><img src="docs/minimaps/hole34.png" width="150" alt="Serpent Stair"><br><b>34. Serpent Stair</b><br>Par 4</td>
<td align="center"><img src="docs/minimaps/hole35.png" width="150" alt="Ball Court"><br><b>35. Ball Court</b><br>Par 4</td>
<td align="center"><img src="docs/minimaps/hole36.png" width="150" alt="Pyramid Road"><br><b>36. Pyramid Road</b><br>Par 5</td>
</tr>
</table>

## Course features

- **Terrain**: rolling hills, uphill/downhill holes, raised tee boxes, bunkers set in bowls and water in sunken basins.
  The HUD shows how far the pin is above or below you (▲ uphill / ▼ downhill).
- **Greens** are raised and sloped, and some have tiers. When putting, a grid and arrows show the slope.
  The arrows point downhill: blue is gentle, yellow is medium, red is steep. Putts break with the slope.
- **Wind you can see**: dandelion seeds, leaves, snow, petals, dust, embers, sprinkles or butterflies (by course theme) drift with the wind, so their speed and direction show it.
- **Camera**: low chase off the tee, then it pulls back over the landing area once the ball passes its apex. When a shot is about to drop
  (hole-in-one, eagle, chip-in, long putt) or narrowly miss, the last 3 seconds switch to a slow-motion close-up at the cup with a heartbeat.
- **Effects and crowd**: impact rings, turf/sand/water/lava sprays, carry-distance tags, slow motion on full swings, crowd reactions.
- **Fringe**: a 2.5 m collar of short grass around each green, so balls roll on and off smoothly (you can putt from it).
- **The cup** is a real hole. A slow ball drops in, and a fast one can lip out.
- **Doglegs and S-curves**: most par 4s and 5s bend (about 30°–55°), and the inside of each corner is tree-lined out of bounds, so you can't simply cut it.
  The default aim follows the hole round the corner: it goes straight at the pin only when the green is in reach and the line stays clear of the trees.
  Otherwise it aims at the farthest reachable point on the fairway and picks a club that won't run through the corner. Landing zones also avoid water and lava.
- **Graphics**: a cloudy sky with a sun glow, sky reflections (water, balls and clubs reflect it), rippling water with shore foam, flowing lava.
  Trees sway in the wind. There is a single graphics level tuned for smoothness; the render resolution adapts to the PC automatically.
- **Language**: Traditional Chinese by default. Press **L** on the big screen to switch between Chinese and English; each phone picks its own under Settings → Language (or add `?lang=en` to the URL).
- **Obstacles and multiple routes**: 54 kinds, 294 in all, 6–11 per hole (windmills, cows, hot-air balloons, desert rock arches,
  lighthouses, ruins, igloos, ice crystals, ski lifts, volcanoes, geysers, pagodas, torii gates, bamboo groves, lollipops, donuts,
  gingerbread houses, pyramids, a ball court, feathered-serpent heads...), and the ball bounces off them. Most holes have two or more
  ways to play: split fairways, corner cuts, safe detours, rolling the ball through a torii gate, or flying it through a donut.
- **Minimap** in the bottom-right corner shows the hole, every player's ball, your aim, the predicted landing spot and the live ball path.

## Adding holes

Add an entry to `HOLES` in `static/course.js`. Each entry sets the tee, pin, a centre-line `path`,
fairway strips, a green circle, bunkers `[x, z, radius]` and water ellipses. Trees are
placed automatically from `seed`. The optional `terrain` entry sets hill height (`amp`), how much
higher the green is than the tee (`rise`), green height (`greenLift`), green slope (`greenSlope`, e.g. `[0.02, 0]` = 2%),
a green tier (`tier`), bunker depth (`bunkerDepth`), tee height (`teeLift`) and hill size (`waveScale` < 1 = choppier).
A water ellipse can have an island: `{ c, rx, rz, isle: { c: [x, z], r } }`, and `kind: 'ice'` or `kind: 'lava'`. Set `theme` to `desert`, `autumn`,
`alpine`, `links`, `winter`, `volcano`, `sakura`, `candy` (the water becomes chocolate) or `maya` (see `THEMES`), and list the hole in a `COURSES` entry so it can be picked.
Lay a hole out roughly straight toward +z, then bend it with `bend: [{ s, deg }]`. Everything past `s` metres along the centre line
(fairways, bunkers, water and islands, green, pin) turns `deg` degrees about that point (positive turns toward +x). Use several bends for an S-curve.
Bent holes use a 32 m rough corridor instead of 38 m (override with `roughW`), so the inside of the corner is out of bounds. Distances are in metres.

Obstacles and extra routes are placed with `[s, off]`: `s` metres along the centre line from the tee, `off` metres to the side
(positive = the golfer's left). They are resolved after the bends, so something placed at a corner stays at the corner.

- `props: [{ k: 'windmill', s: 150, off: 0, size: 1, yaw: 0 }]`: solid obstacles the ball bounces off. Kinds: `rock`, `boulder`,
  `butte` (desert rock pillar), `wall` (dry-stone wall), `windmill`, `barn`, `cabin`, `lighthouse`, `igloo`, `snowman`, `volcano`,
  `spire` (obsidian spike), `pagoda`, `torii` (the ball can roll through the gate), `lantern`, `hay`, `cow`, `scarecrow`,
  `balloon` (floats about 20 m up, so only high shots hit it), `arch` (a desert rock arch you can play through), `saguaro`, `cairn`,
  `pumpkins`, `logpile`, `boat`, `ruins`, `crystal` (ice), `skilift`, `geyser` (erupts about every 10 s), `lavarock`, `bamboo`, `bell`;
  candy: `lollipop` (a big spinning one), `candycane` (an arch the ball can roll under), `gumdrop`, `cupcake`, `donut` (standing up: fly the ball
  through the hole), `gingerhouse`, `icecream`, `cake` (three tiers, flickering candles), `cookie`, `jellybeans`, `chocobar`, `macaron`;
  maya: `pyramid` (step pyramid), `shrine`, `stela` (carved glyphs), `ballcourt` (play between its two walls), `serpent` (feathered-serpent head),
  `sunstone`, `jaguar`, `mayaarch` (a stone arch you can play through), `brazier` and `macaw`.
  Collision shapes are in `PROP_KINDS`.
- `routes: [{ pts: [[s, off], ...], fw: 16 }]`: another mown corridor (with rough around it) for split fairways, corner cuts and detours.
  The default aim picks the farthest safe spot on any route and avoids lines blocked by obstacles.

To look at a hole without starting a game, open `http://localhost:8000/?preview=5&view=tee` (`view` = `tee`, `green` or `orbit`; add `&fx=1` to loop the impact/landing effects).
This page doesn't connect to the game, so it won't replace your real display.

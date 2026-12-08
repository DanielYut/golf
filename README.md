# Pocket Swing Golf

**English** | [繁體中文](README.zh-TW.md)

A party golf game for a big screen where each player's **phone is the golf club**.
The PC/TV shows a 3D course, and players scan a QR code to join. They swing their
phone like a club, and the gyroscope measures the swing.

![Mid-swing: the big screen shows the clubface angle live](docs/screenshots/swing.png)

<table>
<tr>
<td><img src="docs/screenshots/putting.png" alt="Putting: the grid and arrows show the green's slope"></td>
<td width="200"><img src="docs/screenshots/phone.png" alt="Phone controller" width="190"></td>
</tr>
</table>

![Seven courses, seven themes](docs/screenshots/courses.png)

## Run

```bash
pip install -r requirements.txt
python server.py            # add --no-browser to skip opening the display
```

1. The display opens at `http://localhost:8000/`. Put it on the TV or a big monitor.
2. Phones must be on the **same Wi-Fi**. Scan the QR code (or open the `https://<your-ip>:8443/play` URL printed in the console).
3. Phones show a certificate warning, because the server makes its own self-signed
   certificate. Tap *Advanced → Proceed* (Android) or *Show Details → visit this website* (iPhone).
   Motion sensors only work over HTTPS, so this step is needed.
4. The first player to join is the host and taps **Start Game**.

If phones can't connect, allow Python through the Windows Firewall on private networks (ports 8000 and 8443).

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
| `spotify.py` | Spotify login (PKCE), now-playing, play/pause/skip and auto-lowering the volume |
| `static/display.html/.js` | Big-screen game: three.js rendering, turn logic, camera, scorecard |
| `static/controller.html/.js` | Phone UI and swing detection |
| `static/course.js` | Hole layouts, clubs, surfaces and ball physics (shared, testable in Node) |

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
| Grand Tour | | All 28 holes |
| Quick 3 / Random 9 | | 3 or 9 random holes from every course |

## Course features

- **Terrain**: rolling hills, uphill/downhill holes, raised tee boxes, bunkers set in bowls and water in sunken basins.
  The HUD shows how far the pin is above or below you (▲ uphill / ▼ downhill).
- **Greens** are raised and sloped, and some have tiers. When putting, a grid and arrows show the slope.
  The arrows point downhill: blue is gentle, yellow is medium, red is steep. Putts break with the slope.
- **Wind you can see**: dandelion seeds, leaves, snow, petals, dust or embers (by course theme) drift with the wind, so their speed and direction show it.
- **Camera**: low chase off the tee, then it pulls back over the landing area once the ball passes its apex. When a shot is about to drop
  (hole-in-one, eagle, chip-in, long putt) or narrowly miss, the last 3 seconds switch to a slow-motion close-up at the cup with a heartbeat.
- **Effects and crowd**: impact rings, turf/sand/water/lava sprays, carry-distance tags, slow motion on full swings, crowd reactions.
- **Fringe**: a 2.5 m collar of short grass around each green, so balls roll on and off smoothly (you can putt from it).
- **The cup** is a real hole. A slow ball drops in, and a fast one can lip out.
- **Minimap** in the bottom-right corner shows the hole, every player's ball, your aim, the predicted landing spot and the live ball path.

## Adding holes

Add an entry to `HOLES` in `static/course.js`. Each entry sets the tee, pin, a centre-line `path`,
fairway strips, a green circle, bunkers `[x, z, radius]` and water ellipses. Trees are
placed automatically from `seed`. The optional `terrain` entry sets hill height (`amp`), how much
higher the green is than the tee (`rise`), green height (`greenLift`), green slope (`greenSlope`, e.g. `[0.02, 0]` = 2%),
a green tier (`tier`), bunker depth (`bunkerDepth`), tee height (`teeLift`) and hill size (`waveScale` < 1 = choppier).
A water ellipse can have an island: `{ c, rx, rz, isle: { c: [x, z], r } }`, and `kind: 'ice'` or `kind: 'lava'`. Set `theme` to `desert`, `autumn`,
`alpine`, `links`, `winter`, `volcano` or `sakura` (see `THEMES`), and list the hole in a `COURSES` entry so it can be picked.
Holes run toward +z and distances are in metres.

To look at a hole without starting a game, open `http://localhost:8000/?preview=5&view=tee` (`view` = `tee`, `green` or `orbit`; add `&fx=1` to loop the impact/landing effects).
This page doesn't connect to the game, so it won't replace your real display.

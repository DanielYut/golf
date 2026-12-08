// Course data + ball physics. Pure JS (no three.js) so it can be tested in Node.
// World units are metres. y is up; holes run roughly toward +z.

// speed = ball speed (m/s), launch = launch angle (deg), spin = backspin (rpm) at full power.
export const CLUBS = [
  { id: 'driver', name: 'Driver', speed: 63.5, launch: 12.5, spin: 2700 },
  { id: '3w', name: '3 Wood', speed: 59, launch: 11.5, spin: 3700 },
  { id: '5i', name: '5 Iron', speed: 54, launch: 13.5, spin: 5300 },
  { id: '7i', name: '7 Iron', speed: 49, launch: 16.5, spin: 6800 },
  { id: '9i', name: '9 Iron', speed: 43, launch: 21, spin: 8500 },
  { id: 'pw', name: 'Wedge', speed: 38, launch: 27, spin: 9300 },
  { id: 'sw', name: 'Sand Wedge', speed: 30, launch: 32, spin: 10000 },
  { id: 'putter', name: 'Putter', speed: 8, launch: 0, spin: 0, putter: true },
];

// rest = bounce restitution, fric = landing friction, check = backspin bite on landing,
// a0/ac = rolling deceleration (a0 + ac*speed, m/s^2); a0 is also the steepest downhill
// pull a stopped ball resists (5/7*g*grade: 0.5 ~ a 7% slope), lie/spinLie = shot speed/spin from this lie.
export const SURFACES = {
  tee:     { label: 'Tee',      color: [92, 178, 74],   rest: 0.35, fric: 0.40, check: 0.45, a0: 0.5, ac: 0.30, lie: 1.0,  spinLie: 1.0 },
  fairway: { label: 'Fairway',  color: [96, 182, 70],   rest: 0.35, fric: 0.40, check: 0.45, a0: 0.5, ac: 0.30, lie: 1.0,  spinLie: 1.0 },
  fringe:  { label: 'Fringe',   color: [108, 194, 80],  rest: 0.32, fric: 0.42, check: 0.50, a0: 0.45, ac: 0.20, lie: 1.0,  spinLie: 1.0 },
  rough:   { label: 'Rough',    color: [72, 148, 52],   rest: 0.20, fric: 0.60, check: 0.20, a0: 1.2, ac: 0.9,  lie: 0.85, spinLie: 0.55 },
  green:   { label: 'Green',    color: [120, 205, 90],  rest: 0.30, fric: 0.45, check: 0.60, a0: 0.55, ac: 0.12, lie: 1.0, spinLie: 1.0, spinBack: true },
  waste:   { label: 'Waste area', color: [214, 186, 138], rest: 0.15, fric: 0.75, check: 0.1, a0: 2.6, ac: 1.4, lie: 0.85, spinLie: 0.6 },
  ice:     { label: 'Ice',      color: [214, 236, 246], rest: 0.3,  fric: 0.36, check: 0.0, a0: 0.3, ac: 0.16, lie: 0.95, spinLie: 0.7 },
  lava:    { label: 'Lava',     color: [255, 92, 30],   rest: 0,    fric: 1,    check: 0,    a0: 99,  ac: 0,    lie: 0,    spinLie: 0 },
  sand:    { label: 'Bunker',   color: [228, 210, 160], rest: 0.05, fric: 0.90, check: 0.0,  a0: 6.0, ac: 2.0,  lie: 0.6,  spinLie: 0.6 },
  water:   { label: 'Water',    color: [52, 130, 200],  rest: 0,    fric: 1,    check: 0,    a0: 99,  ac: 0,    lie: 0,    spinLie: 0 },
  ob:      { label: 'Out of bounds', color: [52, 114, 42], rest: 0.20, fric: 0.60, check: 0.20, a0: 1.2, ac: 0.9,  lie: 1.0, spinLie: 1.0 },
};

export const GRAVITY = 9.81;
export const FRINGE_W = 2.5;      // collar of short grass around each green
export const CUP_R = 0.24;         // gameplay cup radius (generous)
export const CUP_PULL_R = 0.42;    // a slow ball within this distance of the cup centre is drawn in…
export const CUP_PULL_A = 1.0;     // …with up to this acceleration (m/s^2; green rolling resistance is 0.55)
export const CUP_PULL_VMAX = 0.8;  // …and not at all at or above this speed (m/s)
// Settling: on slopes just steeper than the grass can hold, a ball would otherwise crawl
// downhill at walking-snail pace for ages. After crawling this long it settles to a stop.
const SETTLE = { v: 0.7, t: 1.5, vGreen: 0.35, tGreen: 3.0, cupFree: 1.5, extra: 1.6 };
export const ROUGH_W = 38;         // rough corridor half-width beyond fairway centre line
// Bent holes get a tighter corridor so the inside of a dogleg is tree-lined out of bounds, not a shortcut.
export const roughW = (h) => h.roughW ?? (h.bend ? 32 : ROUGH_W);

// ---------------------------------------------------------------------------
// Holes. `path` is the centre line from tee to green (defines the playable
// corridor). `fairways` are mown strips. Water areas are ellipses.
export const HOLES = [
  {
    name: 'Meadow Opener', par: 4,
    bend: [{ s: 205, deg: -32 }],
    tee: [0, 0], pin: [-28, 262],
    path: [[0, 0], [0, 150], [-15, 215], [-28, 262]],
    fairways: [{ path: [[0, 25], [0, 150], [-15, 215], [-26, 250]], width: 34 }],
    green: { c: [-28, 264], r: 16 },
    bunkers: [[-3, 196, 8], [-48, 250, 7], [-10, 282, 6], [18, 140, 7]],
    water: [],
    seed: 11,
    // amp: rolling-hill height, rise: green vs tee elevation, greenSlope: [dx, dz] grade
    terrain: { amp: 1.6, rise: 3, greenLift: 0.6, greenSlope: [0.006, 0.022] },
  },
  {
    name: 'Lake Hop', par: 3,
    tee: [0, 0], pin: [8, 142],
    path: [[0, 0], [8, 142]],
    fairways: [{ path: [[0, 10], [0, 28]], width: 20 }, { path: [[6, 112], [8, 130]], width: 22 }],
    green: { c: [8, 142], r: 15 },
    bunkers: [[-10, 156, 6], [26, 136, 5], [10, 162, 5]],
    water: [{ c: [3, 75], rx: 34, rz: 30 }],
    seed: 23,
    terrain: { amp: 0.8, rise: -5, teeLift: 1.2, greenLift: 0.5, greenSlope: [0.02, 0.008] },
  },
  {
    name: 'Long Winding', par: 5,
    bend: [{ s: 185, deg: 35 }, { s: 390, deg: -55 }],
    tee: [0, 0], pin: [32, 452],
    path: [[0, 0], [0, 180], [38, 270], [45, 370], [32, 452]],
    fairways: [{ path: [[0, 25], [0, 180], [38, 270], [45, 370], [34, 440]], width: 36 }],
    green: { c: [32, 454], r: 17 },
    bunkers: [[22, 200, 9], [66, 290, 8], [14, 432, 6], [52, 466, 6], [-16, 170, 7]],
    water: [{ c: [5, 330], rx: 16, rz: 42 }],
    seed: 37,
    terrain: { amp: 2.2, rise: 2, greenLift: 0.7, greenSlope: [-0.01, 0.01], tier: { n: [1, 0.35], h: 0.35 } },
  },
  {
    name: 'Sandy Short', par: 3,
    tee: [0, 0], pin: [-6, 112],
    path: [[0, 0], [-6, 112]],
    fairways: [{ path: [[0, 8], [-3, 60], [-5, 98]], width: 18 }],
    green: { c: [-6, 113], r: 12 },
    bunkers: [[-20, 108, 6], [9, 105, 6], [-6, 128, 6], [-2, 86, 5]],
    water: [],
    seed: 41,
    terrain: { amp: 1.0, rise: 1.5, greenLift: 0.9, greenSlope: [0.024, -0.014], bunkerDepth: 0.8 },
  },

  // ---- Sun Mesa (desert: waste areas instead of rough, palms & cacti) ----
  {
    name: 'Oasis Island', par: 3, theme: 'desert',
    tee: [0, 0], pin: [4, 140],
    path: [[0, 0], [4, 140]],
    fairways: [{ path: [[0, 8], [0, 30]], width: 20 }],
    green: { c: [4, 142], r: 13 },
    bunkers: [[15, 150, 3.2]],
    // `isle`: dry land inside the water ellipse (an island green)
    water: [{ c: [2, 136], rx: 38, rz: 33, isle: { c: [4, 142], r: 17 } }],
    seed: 53,
    terrain: { amp: 0.6, rise: -2, teeLift: 1.5, greenLift: 0.5, greenSlope: [0.01, 0.015] },
  },
  {
    name: 'Mesa Drop', par: 4, theme: 'desert',
    bend: [{ s: 172, deg: 35 }],
    tee: [0, 0], pin: [62, 286],
    path: [[0, 0], [0, 170], [62, 286]],
    fairways: [{ path: [[0, 30], [0, 170], [55, 272]], width: 32 }],
    green: { c: [64, 288], r: 15 },
    bunkers: [[-18, 190, 7], [24, 172, 6], [82, 282, 6], [52, 306, 5]],
    water: [],
    seed: 59,
    terrain: { amp: 1.4, rise: -14, teeLift: 5, greenLift: 0.6, greenSlope: [-0.015, 0.02] },
  },
  {
    name: 'Dry Wash', par: 4, theme: 'desert',
    bend: [{ s: 215, deg: -45 }],
    tee: [0, 0], pin: [-10, 330],
    path: [[0, 0], [0, 160], [-10, 330]],
    fairways: [{ path: [[0, 25], [0, 128]], width: 34 }, { path: [[-2, 192], [-9, 318]], width: 30 }],
    green: { c: [-10, 332], r: 14 },
    // a sandy wash crossing the hole diagonally, plus greenside traps
    bunkers: [...Array.from({ length: 14 }, (_, i) => [-62 + i * 9.5, 138 + i * 2.8, 7]), [8, 322, 5], [-28, 340, 5]],
    water: [],
    seed: 61,
    terrain: { amp: 1.8, rise: 4, greenLift: 0.8, greenSlope: [0.02, 0.01] },
  },
  {
    name: 'Sidewinder', par: 5, theme: 'desert',
    bend: [{ s: 150, deg: -25 }, { s: 365, deg: 35 }],
    tee: [0, 0], pin: [12, 474],
    path: [[0, 0], [0, 140], [-50, 240], [-40, 350], [10, 440], [12, 474]],
    fairways: [{ path: [[0, 25], [0, 140], [-50, 240], [-40, 350], [10, 440], [12, 460]], width: 34 }],
    green: { c: [12, 476], r: 16 },
    bunkers: [[25, 150, 7], [-76, 250, 8], [-22, 252, 6], [-62, 358, 7], [36, 448, 6], [-6, 490, 5]],
    water: [{ c: [-6, 300], rx: 14, rz: 26 }],
    seed: 67,
    terrain: { amp: 2.0, rise: -3, greenLift: 0.7, greenSlope: [-0.012, -0.018], tier: { n: [0, 1], h: 0.35 } },
  },

  // ---- Maple Ridge (autumn woods, an alpine par 3) ----
  {
    name: 'Punchbowl', par: 4, theme: 'autumn',
    bend: [{ s: 185, deg: 55 }],
    tee: [0, 0], pin: [0, 322],
    path: [[0, 0], [10, 180], [0, 322]],
    fairways: [{ path: [[0, 25], [10, 180], [2, 305]], width: 32 }],
    // greenLift < 0: the green sits in a hollow and the banks feed the ball in
    green: { c: [0, 324], r: 16 },
    bunkers: [[-22, 200, 7], [30, 160, 7], [21, 338, 5], [-22, 314, 5]],
    water: [],
    seed: 71,
    terrain: { amp: 1.8, rise: 1, greenLift: -1.6, greenSlope: [0.01, -0.01] },
  },
  {
    name: 'Twin Creeks', par: 4, theme: 'autumn',
    bend: [{ s: 225, deg: -50 }],
    tee: [0, 0], pin: [6, 357],
    path: [[0, 0], [-8, 200], [6, 357]],
    fairways: [{ path: [[0, 25], [-6, 126]], width: 32 }, { path: [[-6, 154], [-8, 200], [4, 296]], width: 30 }, { path: [[5, 318], [6, 344]], width: 22 }],
    green: { c: [6, 359], r: 15 },
    bunkers: [[-24, 345, 6], [26, 366, 5], [20, 230, 6]],
    water: [{ c: [0, 140], rx: 70, rz: 5 }, { c: [0, 308], rx: 60, rz: 4.5 }],
    seed: 73,
    terrain: { amp: 1.2, rise: 2, greenLift: 0.6, greenSlope: [-0.018, 0.012] },
  },
  {
    name: 'Summit', par: 3, theme: 'alpine',
    tee: [0, 0], pin: [-6, 165],
    path: [[0, 0], [-6, 165]],
    fairways: [{ path: [[0, 8], [0, 24]], width: 18 }, { path: [[-4, 118], [-5, 150]], width: 22 }],
    green: { c: [-6, 167], r: 14 },
    bunkers: [[12, 160, 5], [-8, 186, 5]],
    water: [{ c: [-28, 138], rx: 15, rz: 12 }],
    seed: 79,
    // tee on a peak ~20 m above the green: the ball hangs in the air and plays shorter
    terrain: { amp: 2.5, rise: -12, teeLift: 8, greenLift: 0.6, greenSlope: [0.015, 0.02] },
  },
  {
    name: 'Lakeside Bend', par: 5, theme: 'autumn',
    bend: [{ s: 232, deg: -25 }],
    tee: [0, 0], pin: [-152, 372],
    path: [[0, 0], [0, 230], [-70, 330], [-152, 372]],
    fairways: [{ path: [[0, 25], [0, 230], [-70, 330], [-138, 366]], width: 36 }],
    green: { c: [-154, 374], r: 16 },
    bunkers: [[22, 240, 8], [-60, 362, 7], [-172, 360, 6], [-150, 394, 6]],
    // cut the corner over the lake if you dare
    water: [{ c: [-82, 224], rx: 48, rz: 55 }],
    seed: 83,
    terrain: { amp: 1.5, rise: 2, greenLift: 0.7, greenSlope: [-0.02, 0.008] },
  },

  // ---- Gale Coast (links: few trees, humpy ground, deep pot bunkers, strong wind) ----
  {
    name: 'Pot Luck', par: 4, theme: 'links',
    bend: [{ s: 215, deg: 50 }],
    tee: [0, 0], pin: [4, 343],
    path: [[0, 0], [0, 343]],
    fairways: [{ path: [[0, 25], [0, 332]], width: 46 }],
    green: { c: [4, 345], r: 17 },
    bunkers: [[-14, 180, 3.5], [12, 205, 3.5], [-4, 232, 3], [18, 252, 3.5], [-18, 272, 3], [6, 292, 3],
              [-12, 318, 3.2], [22, 334, 3.5], [-15, 358, 3]],
    water: [],
    seed: 89,
    // waveScale < 1: shorter, choppier hills (links humps and hollows)
    terrain: { amp: 1.0, waveScale: 0.35, rise: 0, greenLift: 0.3, greenSlope: [0.01, -0.012], bunkerDepth: 1.3 },
  },
  {
    name: 'Sea Cliff', par: 3, theme: 'links',
    tee: [0, 0], pin: [-14, 158],
    path: [[0, 0], [-14, 158]],
    fairways: [{ path: [[0, 8], [0, 25]], width: 18 }, { path: [[-6, 112], [-11, 143]], width: 22 }],
    green: { c: [-14, 160], r: 14 },
    bunkers: [[5, 150, 4], [-1, 174, 3.5]],
    // the sea hugs the left side of the green
    water: [{ c: [-101, 150], rx: 62, rz: 150 }],
    seed: 97,
    terrain: { amp: 1.2, rise: -1, teeLift: 2.5, greenLift: 0.6, greenSlope: [-0.02, 0.01] },
  },
  {
    name: 'Humps & Hollows', par: 4, theme: 'links',
    bend: [{ s: 202, deg: 40 }],
    tee: [0, 0], pin: [42, 334],
    path: [[0, 0], [0, 200], [42, 334]],
    fairways: [{ path: [[0, 25], [0, 200], [38, 320]], width: 40 }],
    green: { c: [44, 336], r: 15 },
    bunkers: [[-14, 215, 3.5], [16, 180, 3], [28, 262, 3.5], [60, 322, 3], [30, 350, 3]],
    water: [],
    seed: 101,
    terrain: { amp: 1.4, waveScale: 0.3, rise: 1, greenLift: 0.4, greenSlope: [0.015, 0.015], bunkerDepth: 1.2 },
  },
  {
    name: 'Home Stretch', par: 5, theme: 'links',
    bend: [{ s: 255, deg: -50 }],
    tee: [0, 0], pin: [0, 472],
    path: [[0, 0], [-10, 250], [0, 472]],
    fairways: [{ path: [[0, 25], [-10, 250], [-2, 428]], width: 42 }, { path: [[0, 448], [0, 458]], width: 30 }],
    green: { c: [0, 474], r: 17 },
    bunkers: [[-30, 262, 4], [14, 300, 3.5], [-18, 382, 3.5], [21, 470, 4], [-21, 486, 4]],
    // a burn crossing in front of the green
    water: [{ c: [0, 438], rx: 55, rz: 4 }],
    seed: 103,
    terrain: { amp: 1.2, waveScale: 0.5, rise: -2, greenLift: 0.5, greenSlope: [0, -0.018], tier: { n: [0, 1], h: 0.3 }, bunkerDepth: 1.1 },
  },
  // ---- Frost Peak (winter: snow, snow-capped pines; frozen lakes are ICE - playable, the ball skids) ----
  {
    name: 'Ice Rink', par: 3, theme: 'winter',
    tee: [0, 0], pin: [2, 148],
    path: [[0, 0], [2, 148]],
    fairways: [{ path: [[0, 8], [0, 28]], width: 20 }, { path: [[1, 128], [2, 136]], width: 22 }],
    green: { c: [2, 150], r: 14 },
    bunkers: [[-16, 160, 5], [20, 156, 4.5]],
    // land short on the ice and the ball skates on toward the green
    water: [{ c: [0, 114], rx: 28, rz: 13, kind: 'ice' }],
    seed: 107,
    terrain: { amp: 0.6, rise: 0, teeLift: 1.2, greenLift: 0.3, greenSlope: [0.012, -0.01] },
  },
  {
    name: 'Avalanche', par: 4, theme: 'winter',
    bend: [{ s: 192, deg: -30 }],
    tee: [0, 0], pin: [-58, 302],
    path: [[0, 0], [0, 190], [-58, 302]],
    fairways: [{ path: [[0, 28], [0, 190], [-52, 290]], width: 32 }],
    green: { c: [-60, 305], r: 15 },
    bunkers: [[-22, 205, 7], [22, 215, 7], [-38, 318, 5], [-78, 292, 5]],
    water: [{ c: [-40, 150], rx: 22, rz: 40 }],
    seed: 109,
    terrain: { amp: 1.8, rise: -11, teeLift: 4, greenLift: 0.6, greenSlope: [0.015, 0.015] },
  },
  {
    name: 'Glacier Run', par: 5, theme: 'winter',
    bend: [{ s: 205, deg: 45 }],
    tee: [0, 0], pin: [-10, 482],
    path: [[0, 0], [8, 200], [0, 330], [-10, 482]],
    fairways: [{ path: [[0, 28], [8, 200], [0, 330], [-9, 466]], width: 34 }],
    green: { c: [-10, 485], r: 16 },
    bunkers: [[-20, 220, 7], [-28, 470, 5], [8, 498, 5], [-26, 340, 6]],
    // a frozen lake along the right: risky shortcut, the ball can slide a long way
    water: [{ c: [62, 270], rx: 34, rz: 95, kind: 'ice' }, { c: [12, 440], rx: 12, rz: 9 }],
    seed: 113,
    terrain: { amp: 1.6, rise: 3, greenLift: 0.7, greenSlope: [-0.015, 0.012], tier: { n: [1, 0.5], h: 0.3 } },
  },
  {
    name: 'Snow Globe', par: 3, theme: 'winter',
    tee: [0, 0], pin: [-4, 104],
    path: [[0, 0], [-4, 104]],
    fairways: [{ path: [[0, 8], [-2, 82]], width: 16 }],
    green: { c: [-4, 106], r: 11 },
    // ring of snow-drift bunkers around a raised green
    bunkers: Array.from({ length: 7 }, (_, i) => { const a = Math.PI * (0.15 + i * 0.25); return [-4 + Math.cos(a) * 15, 106 + Math.sin(a) * 15, 4]; }),
    water: [],
    seed: 127,
    terrain: { amp: 1.2, rise: 2, greenLift: 1.4, greenSlope: [0.02, 0.01], bunkerDepth: 0.9 },
  },

  // ---- Ember Isle (volcano: black sand, glowing lava hazards, smoky dusk sky) ----
  {
    name: 'Lava Moat', par: 3, theme: 'volcano',
    tee: [0, 0], pin: [-6, 132],
    path: [[0, 0], [-6, 132]],
    fairways: [{ path: [[0, 8], [0, 30]], width: 20 }],
    green: { c: [-6, 134], r: 12 },
    water: [{ c: [-4, 130], rx: 34, rz: 30, kind: 'lava', isle: { c: [-6, 134], r: 16 } }],
    bunkers: [[6, 140, 3]],
    seed: 131,
    terrain: { amp: 0.8, rise: 1, teeLift: 1.5, greenLift: 0.7, greenSlope: [-0.012, 0.016] },
  },
  {
    name: 'Caldera', par: 4, theme: 'volcano',
    bend: [{ s: 205, deg: 45 }],
    tee: [0, 0], pin: [8, 318],
    path: [[0, 0], [4, 160], [8, 318]],
    fairways: [{ path: [[0, 28], [2, 112]], width: 32 }, { path: [[3, 140], [4, 200], [8, 300]], width: 30 }],
    // green in the crater floor: the rim funnels balls down onto it
    green: { c: [8, 320], r: 16 },
    bunkers: [[-14, 300, 5], [28, 312, 5], [10, 342, 5]],
    water: [{ c: [0, 126], rx: 70, rz: 6, kind: 'lava' }],
    seed: 137,
    terrain: { amp: 1.6, rise: 4, greenLift: -2.2, greenSlope: [0.01, 0.012] },
  },
  {
    name: 'Obsidian Flow', par: 4, theme: 'volcano',
    bend: [{ s: 182, deg: 30 }],
    tee: [0, 0], pin: [60, 300],
    path: [[0, 0], [0, 180], [60, 300]],
    fairways: [{ path: [[0, 28], [0, 180], [54, 290]], width: 28 }],
    green: { c: [62, 303], r: 14 },
    bunkers: [[-18, 190, 6], [44, 318, 4.5], [80, 292, 4.5]],
    // lava lake on the inside of the dogleg
    water: [{ c: [52, 200], rx: 30, rz: 42, kind: 'lava' }],
    seed: 139,
    terrain: { amp: 1.4, rise: 2, greenLift: 0.6, greenSlope: [-0.016, 0.014] },
  },
  {
    name: 'Eruption', par: 5, theme: 'volcano',
    bend: [{ s: 245, deg: -45 }],
    tee: [0, 0], pin: [-20, 470],
    path: [[0, 0], [-10, 230], [-20, 470]],
    fairways: [{ path: [[0, 28], [-6, 150]], width: 34 }, { path: [[-8, 190], [-10, 230], [-18, 455]], width: 32 }],
    green: { c: [-20, 473], r: 16 },
    bunkers: [[20, 140, 6], [-34, 300, 6], [-2, 460, 5], [-38, 482, 5]],
    // climbing toward the volcano: two lava streams and a lava pool by the green
    water: [{ c: [-6, 170], rx: 60, rz: 6, kind: 'lava' }, { c: [-14, 380], rx: 55, rz: 5, kind: 'lava' }, { c: [12, 440], rx: 12, rz: 9, kind: 'lava' }],
    seed: 149,
    terrain: { amp: 1.8, rise: 10, greenLift: 0.7, greenSlope: [0.012, -0.02], tier: { n: [0, 1], h: 0.3 } },
  },

  // ---- Sakura Garden (Japanese garden: cherry blossoms, koi ponds, raked-sand traps, small greens) ----
  {
    name: 'Koi Pond', par: 3, theme: 'sakura',
    tee: [0, 0], pin: [8, 122],
    path: [[0, 0], [8, 122]],
    fairways: [{ path: [[0, 8], [0, 26]], width: 18 }, { path: [[6, 98], [7, 110]], width: 18 }],
    green: { c: [8, 124], r: 11 },
    bunkers: [[22, 128, 4], [-2, 138, 3.5]],
    water: [{ c: [-14, 90], rx: 15, rz: 18 }],
    seed: 151,
    terrain: { amp: 0.9, rise: 1, greenLift: 0.6, greenSlope: [-0.018, 0.01] },
  },
  {
    name: 'Stone Bridge', par: 4, theme: 'sakura',
    bend: [{ s: 205, deg: -45 }],
    tee: [0, 0], pin: [-24, 318],
    path: [[0, 0], [-6, 180], [-24, 318]],
    fairways: [{ path: [[0, 28], [-4, 140]], width: 28 }, { path: [[-6, 192], [-22, 304]], width: 26 }],
    green: { c: [-24, 321], r: 13 },
    bunkers: [[14, 150, 5], [-40, 330, 4.5], [-6, 330, 4]],
    // a stream crossing the hole at an angle
    water: [{ c: [-6, 166], rx: 64, rz: 6 }, { c: [30, 250], rx: 14, rz: 18 }],
    seed: 157,
    terrain: { amp: 1.2, rise: 2, greenLift: 0.6, greenSlope: [0.014, 0.016] },
  },
  {
    name: 'Zen Garden', par: 3, theme: 'sakura',
    tee: [0, 0], pin: [0, 96],
    path: [[0, 0], [0, 96]],
    fairways: [{ path: [[0, 8], [0, 24]], width: 16 }],
    green: { c: [0, 98], r: 10 },
    // raked sand everywhere between tee and green, a few grass islands
    bunkers: [[-10, 50, 9], [10, 62, 9], [-6, 74, 7], [13, 92, 4], [-13, 100, 4], [0, 112, 4]],
    water: [{ c: [-24, 88], rx: 8, rz: 10 }],
    seed: 163,
    terrain: { amp: 0.6, rise: 0.5, greenLift: 0.5, greenSlope: [0.01, -0.02], bunkerDepth: 0.35 },
  },
  {
    name: 'Temple Path', par: 5, theme: 'sakura',
    bend: [{ s: 165, deg: -35 }, { s: 335, deg: 40 }],
    tee: [0, 0], pin: [20, 466],
    path: [[0, 0], [-30, 160], [10, 320], [20, 466]],
    fairways: [{ path: [[0, 28], [-30, 160], [10, 320], [19, 452]], width: 32 }],
    green: { c: [20, 469], r: 15 },
    bunkers: [[0, 160, 6], [-50, 220, 6], [30, 300, 6], [4, 470, 4.5], [36, 478, 4.5]],
    water: [{ c: [-62, 120], rx: 20, rz: 26 }, { c: [40, 380], rx: 16, rz: 22 }],
    seed: 167,
    // uphill toward the temple, two-tier green
    terrain: { amp: 1.5, rise: 7, greenLift: 0.7, greenSlope: [-0.01, 0.012], tier: { n: [0.3, 1], h: 0.35 } },
  },
];

/** Rounds the host can pick in the lobby (indices into HOLES). */
// ---------------------------------------------------------------------------
// Bends. A hole is laid out roughly straight, then `bend: [{ s, deg }]` turns everything
// past arc length `s` along the centre line about that point (positive deg = toward +x).
// Fairways, bunkers, water (+ islands), green and pin move together, so the layout
// around the corner stays intact while the hole becomes a real dogleg / S-curve.

function pathCum(path) {
  const cum = [0];
  for (let i = 1; i < path.length; i++) cum.push(cum[i - 1] + Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1]));
  return cum;
}
/** Arc length along `path` of the point closest to (x, z). */
export function pathS(path, x, z, cum = pathCum(path)) {
  let best = Infinity, bs = 0;
  for (let i = 0; i < path.length - 1; i++) {
    const [ax, az] = path[i], [bx, bz] = path[i + 1], dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz || 1e-9;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / L2));
    const d = Math.hypot(x - ax - dx * t, z - az - dz * t);
    if (d < best) { best = d; bs = cum[i] + t * (cum[i + 1] - cum[i]); }
  }
  return bs;
}
/** Point on `path` at arc length s. */
export function pathAt(path, s, cum = pathCum(path)) {
  s = Math.max(0, Math.min(cum[cum.length - 1], s));
  let i = 0;
  while (i < path.length - 2 && cum[i + 1] < s) i++;
  const t = (s - cum[i]) / ((cum[i + 1] - cum[i]) || 1e-9);
  return [path[i][0] + (path[i + 1][0] - path[i][0]) * t, path[i][1] + (path[i + 1][1] - path[i][1]) * t];
}
export const pathLength = (path) => { const c = pathCum(path); return c[c.length - 1]; };

// Rotation in the x/z plane with the same convention as THREE's rotateY(th).
const rotV = (x, z, th) => [x * Math.cos(th) + z * Math.sin(th), -x * Math.sin(th) + z * Math.cos(th)];
/** (x, z) in a water ellipse's own frame (it may be rotated by w.rot). */
export function ellLocal(w, x, z) { return rotV(x - w.c[0], z - w.c[1], -(w.rot || 0)); }

function applyBend(h, b) {
  const path0 = h.path, cum = pathCum(path0);
  const [px, pz] = pathAt(path0, b.s, cum), th = b.deg * Math.PI / 180;
  const sOf = (q) => pathS(path0, q[0], q[1], cum);
  const rot = (q) => { const [x, z] = rotV(q[0] - px, q[1] - pz, th); return [px + x, pz + z]; };
  const bendLine = (line) => {
    const out = [];
    line.forEach((v, i) => {
      const sv = sOf(v);
      if (i > 0) {
        const u = line[i - 1], su = sOf(u);
        if ((su <= b.s) !== (sv <= b.s)) { const t = (b.s - su) / (sv - su); out.push([u[0] + (v[0] - u[0]) * t, u[1] + (v[1] - u[1]) * t]); }
      }
      out.push(sv > b.s ? rot(v) : v);
    });
    return out;
  };
  h.path = bendLine(path0);
  for (const f of h.fairways) f.path = bendLine(f.path);
  h.bunkers = h.bunkers.map(k => sOf(k) > b.s ? [...rot(k), k[2]] : k);
  h.water = h.water.map(w => {
    if (sOf(w.c) <= b.s) return w;
    return { ...w, c: rot(w.c), rot: (w.rot || 0) + th, ...(w.isle ? { isle: { ...w.isle, c: rot(w.isle.c) } } : {}) };
  });
  h.pin = rot(h.pin);
  h.green = { ...h.green, c: rot(h.green.c) };
  const T = h.terrain;
  if (T?.greenSlope) T.greenSlope = rotV(T.greenSlope[0], T.greenSlope[1], th);
  if (T?.tier) T.tier = { ...T.tier, n: rotV(T.tier.n[0], T.tier.n[1], th) };
}
for (const h of HOLES) for (const b of h.bend || []) applyBend(h, b);

/**
 * Where to play from `pos`: the pin if it's within `reach` and the straight line to it
 * stays inside the playing corridor; otherwise the farthest point along the centre line
 * that is within reach and can be reached without cutting through the trees / out of bounds.
 */
export function playLine(h, pos, reach) {
  // `land`: fraction of the way where the ball comes down and rolls; that stretch must be dry
  // (carrying water is fine, landing in it is not).
  // basins slope down into the water, so keep the landing zone a few metres from any edge
  const wet = (x, z) => { const sf = surfaceAt(h, x, z); return sf === 'water' || sf === 'lava'; };
  const wetNear = (x, z) => wet(x, z) || wet(x + 7, z) || wet(x - 7, z) || wet(x, z + 7) || wet(x, z - 7);
  const clear = (tx, tz, land, margin = true) => {
    const d = Math.hypot(tx - pos.x, tz - pos.z), n = Math.ceil(d / 4);
    for (let i = 1; i <= n; i++) {
      const t = i / n, x = pos.x + (tx - pos.x) * t, z = pos.z + (tz - pos.z) * t;
      if (i < n && distToPath(x, z, h.path) > roughW(h) - 10) return false;
      if (t >= land && (margin ? wetNear(x, z) : wet(x, z))) return false;
    }
    return true;
  };
  const dPin = Math.hypot(h.pin[0] - pos.x, h.pin[1] - pos.z);
  if (dPin <= reach && clear(h.pin[0], h.pin[1], dPin < 170 ? 0.9 : 0.78, false)) return { x: h.pin[0], z: h.pin[1], pin: true };
  const cum = pathCum(h.path), total = cum[cum.length - 1], s0 = pathS(h.path, pos.x, pos.z, cum);
  let best = null;
  for (let s = s0 + 8; s <= total; s += 4) {
    const [x, z] = pathAt(h.path, s, cum);
    if (Math.hypot(x - pos.x, z - pos.z) <= reach && clear(x, z, 0.72)) best = { x, z, pin: false };
  }
  return best || { x: h.pin[0], z: h.pin[1], pin: true };
}

export const COURSES = [
  { name: 'Greenfield Park', desc: 'Meadows, a lake and a long par 5', holes: [0, 1, 2, 3] },
  { name: 'Sun Mesa', desc: 'Desert: island green, mesa drop, sandy washes', holes: [4, 5, 6, 7] },
  { name: 'Maple Ridge', desc: 'Autumn woods, creeks and a mountain-top tee', holes: [8, 9, 10, 11] },
  { name: 'Gale Coast', desc: 'Windy links, pot bunkers and a sea cliff', holes: [12, 13, 14, 15] },
  { name: 'Frost Peak', desc: 'Winter: frozen lakes you can skate a ball across', holes: [16, 17, 18, 19] },
  { name: 'Ember Isle', desc: 'Volcano: lava moats, a crater green, lava rivers', holes: [20, 21, 22, 23] },
  { name: 'Sakura Garden', desc: 'Cherry blossoms, koi ponds and raked sand', holes: [24, 25, 26, 27] },
  { name: 'Grand Tour', desc: `All ${HOLES.length} holes`, holes: HOLES.map((_, i) => i) },
  { name: 'Quick 3', desc: '3 random holes', holes: null, random: 3 },
  { name: 'Random 9', desc: '9 random holes from every course', holes: null, random: 9 },
];

/** Look & feel per theme (display uses the colours/sky, physics uses `waste`, game uses `wind`). */
export const THEMES = {
  meadow: {},
  desert: {
    colors: { fairway: [138, 172, 74], tee: [132, 168, 72], fringe: [146, 186, 82], green: [124, 196, 86], ob: [190, 150, 104] },
    roughIsWaste: true,
    sky: [0x3f8ad6, 0xf4dcb4], fog: 0xeedcbc, ground: 0xa07850, hills: [0xc4885a, 0xb47448],
    trees: { n: 110, kinds: [0, 0, 0.45, 0.55], rough: 0.06 },
  },
  autumn: {
    colors: { rough: [92, 138, 52], ob: [84, 120, 46] },
    sky: [0x4f8fd4, 0xf1dcc0], fog: 0xe6d8c6, ground: 0x6a6a3a, hills: [0x8a6a3a, 0xa0603a],
    trees: { n: 300, kinds: [0.25, 0.75, 0, 0], rough: 0.1 }, leaves: [[0.02, 0.75, 0.42], [0.07, 0.8, 0.45], [0.11, 0.75, 0.42], [0.0, 0.65, 0.34], [0.25, 0.45, 0.26]],
  },
  alpine: {
    colors: { rough: [70, 128, 64], ob: [96, 120, 92] },
    sky: [0x2f78d0, 0xe4f0fa], fog: 0xdbe8f2, ground: 0x6f8466, hills: [0xe8eef4, 0xc8d4de],
    trees: { n: 260, kinds: [1, 0, 0, 0], rough: 0.09 },
  },
  links: {
    colors: { fairway: [124, 172, 78], tee: [120, 168, 76], fringe: [124, 184, 82], rough: [158, 160, 86], ob: [146, 146, 80] },
    sky: [0x6f97bd, 0xdfe6ea], fog: 0xd6dee2, ground: 0x8a8a52, hills: [0xd4c294, 0xc2ae80],
    trees: { n: 14, kinds: [0.3, 0.7, 0, 0], rough: 0.01 }, wind: 1.8,
  },
};
THEMES.winter = {
  colors: { fairway: [120, 168, 112], tee: [116, 164, 110], fringe: [126, 178, 116], green: [112, 186, 104],
            rough: [226, 234, 240], ob: [236, 242, 246], sand: [250, 252, 255] },
  sky: [0x7fa4cc, 0xe8eef4], fog: 0xe4ebf1, ground: 0xc8d2da, hills: [0xf4f7fa, 0xdfe7ee],
  trees: { n: 220, kinds: [1, 0, 0, 0], rough: 0.08 }, leaves: [[0.38, 0.35, 0.2], [0.4, 0.3, 0.24]], snowCaps: true,
  light: { sun: 0xfff6ee, sunI: 2.2, hemi: 0xeef6ff, hemiI: 1.6 },
};
THEMES.volcano = {
  colors: { fairway: [88, 140, 66], tee: [84, 136, 62], fringe: [96, 150, 70], green: [104, 170, 76],
            waste: [58, 52, 52], ob: [46, 40, 40], sand: [92, 86, 84] },
  roughIsWaste: true,
  sky: [0x3a2c3c, 0xd9785a], fog: 0x8a5a4e, ground: 0x3a2a24, hills: [0x2e2626, 0x3c302c],
  trees: { n: 90, kinds: [0, 0.2, 0.8, 0], rough: 0.04 }, leaves: [[0.22, 0.4, 0.22]],
  light: { sun: 0xffb27a, sunI: 2.0, hemi: 0xffc6a0, hemiI: 1.0 }, wind: 1.2, volcano: true,
};
THEMES.sakura = {
  colors: { rough: [96, 150, 70], sand: [236, 230, 214] },
  sky: [0x6fa6e0, 0xfbe6ee], fog: 0xf2e2ea, ground: 0x5a7a46, hills: [0x7a9a6a, 0xd6a8be],
  trees: { n: 240, kinds: [0.15, 0.85, 0, 0], rough: 0.1 },
  leaves: [[0.93, 0.6, 0.82], [0.95, 0.55, 0.78], [0.97, 0.7, 0.86], [0.92, 0.45, 0.72], [0.3, 0.4, 0.28]], coneLeaves: [[0.33, 0.4, 0.2]],
  light: { sun: 0xfff0f4, sunI: 2.4, hemi: 0xfff0f6, hemiI: 1.4 }, wind: 0.6,
};
export const themeOf = (h) => THEMES[h.theme] || THEMES.meadow;
export const surfaceColor = (h, s) => themeOf(h).colors?.[s] || SURFACES[s].color;

// ---------------------------------------------------------------------------
// Geometry helpers

function distToSegment(px, pz, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az;
  const len2 = dx * dx + dz * dz || 1e-9;
  let t = ((px - ax) * dx + (pz - az) * dz) / len2;
  t = Math.max(0, Math.min(1, t));
  const cx = ax + dx * t, cz = az + dz * t;
  return Math.hypot(px - cx, pz - cz);
}

export function distToPath(px, pz, path) {
  let best = Infinity;
  for (let i = 0; i < path.length - 1; i++) {
    const d = distToSegment(px, pz, path[i][0], path[i][1], path[i + 1][0], path[i + 1][1]);
    if (d < best) best = d;
  }
  return best;
}

export function surfaceAt(h, x, z) {
  for (const w of h.water) {
    const [lx, lz] = ellLocal(w, x, z), dx = lx / w.rx, dz = lz / w.rz;
    if (dx * dx + dz * dz < 1 && !(w.isle && Math.hypot(x - w.isle.c[0], z - w.isle.c[1]) < w.isle.r)) return w.kind === 'ice' ? 'ice' : w.kind === 'lava' ? 'lava' : 'water';
  }
  for (const b of h.bunkers) if (Math.hypot(x - b[0], z - b[1]) < b[2]) return 'sand';
  const g = h.green;
  const dg = Math.hypot(x - g.c[0], z - g.c[1]);
  if (dg < g.r) return 'green';
  if (dg < g.r + FRINGE_W) return 'fringe';
  if (Math.abs(x - h.tee[0]) < 5 && Math.abs(z - h.tee[1]) < 7) return 'tee';
  for (const f of h.fairways) if (distToPath(x, z, f.path) < f.width / 2) return 'fairway';
  if (distToPath(x, z, h.path) < roughW(h) || dg < g.r + 30 ||
      Math.hypot(x - h.tee[0], z - h.tee[1]) < 30) return themeOf(h).roughIsWaste ? 'waste' : 'rough';
  return 'ob';
}

// Deterministic PRNG so every display renders the same trees.
export function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function holeBounds(h, margin = 70) {
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  const pts = [...h.path, h.green.c, h.tee];
  for (const w of h.water) { const r = Math.max(w.rx, w.rz); pts.push([w.c[0] - r, w.c[1] - r], [w.c[0] + r, w.c[1] + r]); }
  for (const [x, z] of pts) {
    minX = Math.min(minX, x); maxX = Math.max(maxX, x);
    minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z);
  }
  return { minX: minX - margin, maxX: maxX + margin, minZ: minZ - margin, maxZ: maxZ + margin };
}

export function makeTrees(h) {
  if (h._trees) return h._trees;
  const rnd = mulberry32(h.seed);
  const b = holeBounds(h, 75);
  const trees = [];
  const TT = themeOf(h).trees || {};
  const maxN = TT.n ?? 260, kinds = TT.kinds || [0.5, 0.5, 0, 0], roughP = TT.rough ?? 0.08, obP = Math.min(0.55, 0.55 * maxN / 260 * 1.6);
  for (let i = 0; i < 4000 && trees.length < maxN; i++) {
    const x = b.minX + rnd() * (b.maxX - b.minX);
    const z = b.minZ + rnd() * (b.maxZ - b.minZ);
    const s = surfaceAt(h, x, z);
    const d = distToPath(x, z, h.path);
    let ok = false;
    if (s === 'ob' && d < roughW(h) + 30) ok = rnd() < obP;
    else if ((s === 'rough' || s === 'waste') && d > 24 && Math.hypot(x - h.green.c[0], z - h.green.c[1]) > h.green.r + 12 &&
             Math.hypot(x - h.tee[0], z - h.tee[1]) > 20) ok = rnd() < roughP;
    if (!ok) continue;
    if (trees.some(t => Math.hypot(t.x - x, t.z - z) < 4.5)) continue;
    const t = { x, z, y: heightAt(h, x, z), r: 1.6 + rnd() * 1.4, h: 7 + rnd() * 7, kind: 0 };
    let u = rnd(); while (t.kind < 3 && u >= kinds[t.kind]) u -= kinds[t.kind++];
    if (t.kind === 2) { t.h += 3; t.y0 = t.h * 0.72; t.r *= 1.1; }          // palm: only the crown blocks
    else if (t.kind === 3) { t.h = 2.4 + (t.h - 7) * 0.4; t.r = 0.45 + (t.r - 1.6) * 0.25; t.y0 = 0.2; } // cactus
    trees.push(t);
  }
  h._trees = trees;
  return trees;
}

// ---------------------------------------------------------------------------
// Terrain: a smooth height field (metres). Rolling hills + an overall rise from
// tee to green, a flat raised tee box, a raised sloping green (optionally with a
// tier), bowl-shaped bunkers and water basins. Holes without `terrain` are flat.

export const smoothstep = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const lerp = (a, b, t) => a + (b - a) * t;

function terrainCache(h) {
  if (h._tc) return h._tc;
  const T = h.terrain;
  const rnd = mulberry32(h.seed * 977 + 13);
  const waves = [[170, 1], [115, 0.6], [75, 0.35], [45, 0.15]].map(([lam, a]) => {
    const ang = rnd() * Math.PI * 2, k = 2 * Math.PI / (lam * (T.waveScale ?? 1));
    return { kx: Math.cos(ang) * k, kz: Math.sin(ang) * k, ph: rnd() * Math.PI * 2, a: a * T.amp };
  });
  const dx = h.pin[0] - h.tee[0], dz = h.pin[1] - h.tee[1];
  const tc = { T, waves, bounds: holeBounds(h, 95), dx, dz, L2: dx * dx + dz * dz };
  h._tc = tc;
  tc.greenBase = rawBase(h, tc, h.green.c[0], h.green.c[1]) + (T.greenLift ?? 0.6);
  tc.teeBase = rawBase(h, tc, h.tee[0], h.tee[1]) + (T.teeLift ?? 0.3);
  // water level: a little below the lowest point of its shore (so it never floats above land)
  tc.water = h.water.map(w => {
    let lo = Infinity;
    for (let i = 0; i < 48; i++) {
      const a = i / 48 * Math.PI * 2, [ox, oz] = rotV(Math.cos(a) * w.rx * 1.05, Math.sin(a) * w.rz * 1.05, w.rot || 0), x = w.c[0] + ox, z = w.c[1] + oz;
      if (x > tc.bounds.minX && x < tc.bounds.maxX && z > tc.bounds.minZ && z < tc.bounds.maxZ) lo = Math.min(lo, landHeight(h, tc, x, z));
    }
    return { ...w, level: (lo === Infinity ? rawBase(h, tc, w.c[0], w.c[1]) : lo) - (w.kind === 'ice' ? 0.15 : 0.5) };
  });
  if (T.tier) { const n = Math.hypot(T.tier.n[0], T.tier.n[1]); tc.tierN = [T.tier.n[0] / n, T.tier.n[1] / n]; }
  return tc;
}

function rawBase(h, tc, x, z) {
  const t = Math.max(-0.2, Math.min(1.2, ((x - h.tee[0]) * tc.dx + (z - h.tee[1]) * tc.dz) / tc.L2));
  let y = tc.T.rise * t, hills = 0;
  for (const w of tc.waves) hills += w.a * Math.sin(w.kx * x + w.kz * z + w.ph);
  // calm the hills around the green so its banks stay playable (no walls / pits)
  const g = h.green, dg = Math.hypot(x - g.c[0], z - g.c[1]);
  return y + hills * (0.25 + 0.75 * smoothstep(g.r + 8, g.r + 75, dg));
}

/** Height of the green's putting surface (plane + optional tier) at x,z. */
function greenSurface(h, tc, x, z) {
  const dx = x - h.green.c[0], dz = z - h.green.c[1];
  const s = tc.T.greenSlope || [0, 0];
  let y = tc.greenBase + s[0] * dx + s[1] * dz;
  if (tc.tierN) y += tc.T.tier.h * smoothstep(-2.5, 2.5, tc.tierN[0] * dx + tc.tierN[1] * dz);
  return y;
}

function landHeight(h, tc, x, z) {
  let y = rawBase(h, tc, x, z);
  const tdx = Math.max(0, Math.abs(x - h.tee[0]) - 5), tdz = Math.max(0, Math.abs(z - h.tee[1]) - 7);
  y = lerp(y, tc.teeBase, 1 - smoothstep(0, 16, Math.hypot(tdx, tdz)));
  const g = h.green, dg = Math.hypot(x - g.c[0], z - g.c[1]);
  if (dg < g.r + 28) y = lerp(y, greenSurface(h, tc, x, z), 1 - smoothstep(g.r + FRINGE_W, g.r + 28, dg));
  const depth = tc.T.bunkerDepth ?? 0.6;
  for (const b of h.bunkers) {
    const u = Math.hypot(x - b[0], z - b[1]) / b[2];
    if (u < 1) y -= depth * Math.pow(1 - u * u, 1.5);
  }
  const B = tc.bounds;
  return y * smoothstep(0, 45, Math.min(x - B.minX, B.maxX - x, z - B.minZ, B.maxZ - z));
}

/**
 * Ground height at x,z. For physics, water is a flat surface at its level; with
 * render=true the basin under the water is returned instead.
 */
export function heightAt(h, x, z, render = false) {
  if (!h.terrain) return 0;
  const tc = terrainCache(h);
  let y = landHeight(h, tc, x, z);
  for (const w of tc.water) {
    const [lx, lz] = ellLocal(w, x, z), e = Math.hypot(lx / w.rx, lz / w.rz);
    if (e < 1 && w.isle) {
      // island: land inside isle.r, a short beach down into the water around it
      const di = Math.hypot(x - w.isle.c[0], z - w.isle.c[1]);
      if (di < w.isle.r) { y = lerp(y, w.level + 0.05, smoothstep(w.isle.r - 2.5, w.isle.r + 0.2, di)); continue; }
      y = render ? lerp(w.level + 0.05, lerp(w.level + 0.1, w.level - 1.2, smoothstep(1, 0.75, e)), smoothstep(w.isle.r, w.isle.r + 5, di)) : w.level;
    } else if (e < 1) y = render && w.kind !== 'ice' ? lerp(w.level + 0.1, w.level - 1.2, smoothstep(1, 0.75, e)) : w.level;
    else { const sh = 1 + Math.min(0.3, 9 / Math.min(w.rx, w.rz)); if (e < sh) y = lerp(y, w.level + 0.1, 1 - smoothstep(1, sh, e)); }
  }
  return y;
}

/** Ground gradient (dH/dx, dH/dz). */
export function slopeAt(h, x, z) {
  if (!h.terrain) return { gx: 0, gz: 0 };
  const e = 0.05;
  return {
    gx: (heightAt(h, x + e, z) - heightAt(h, x - e, z)) / (2 * e),
    gz: (heightAt(h, x, z + e) - heightAt(h, x, z - e)) / (2 * e),
  };
}

export function waterLevels(h) { return h.terrain ? terrainCache(h).water.map(w => w.level) : h.water.map(() => 0); }

// ---------------------------------------------------------------------------
// Ball physics: a real golf-ball flight model.
//  - Aerodynamic drag and Magnus lift from spin, using the ball's air-relative
//    velocity (so wind works naturally). Coefficients depend on spin ratio
//    S = r*omega/v, following published golf-ball wind-tunnel fits.
//  - Backspin makes the ball climb and land steeply; a tilted spin axis curves
//    it (straight at first, bending more as it slows, like a real slice/hook).
//  - Landing uses friction + backspin "check"; rolling uses grass resistance.

const RHO = 1.225;                          // air density kg/m^3
export const BALL_R = 0.02135;              // m
const BALL_M = 0.04593;                     // kg
const AERO_K = 0.5 * RHO * Math.PI * BALL_R * BALL_R / BALL_M;   // accel = K * C * v^2
const RPM = Math.PI / 30;
const RAD = Math.PI / 180;
const SPIN_DECAY = 0.04;                    // fraction of spin lost per second in the air
const MAX_TILT = 24;                        // spin-axis tilt (deg) at curve = +-1

export function aero(S) {
  const cd = 0.21 + 0.25 * S;
  const cl = Math.min(0.34, 0.04 + 1.45 * S);
  return { cd, cl };
}

const windScale = (y) => Math.min(1.15, 0.45 + y / 30);   // wind is weaker near the ground

export function launch(club, power, aimAngle, lie, curve, spinLie = 1) {
  const sp = club.speed * power * lie;
  const la = club.launch * RAD;
  const dx = Math.sin(aimAngle), dz = Math.cos(aimAngle);
  const v = { x: dx * sp * Math.cos(la), y: sp * Math.sin(la), z: dz * sp * Math.cos(la) };
  if (club.putter) return { v, w: { x: 0, y: 0, z: 0 }, state: 'roll' };
  // Backspin axis points to the right of travel; tilting it (down = slice) curves the ball.
  const tilt = Math.max(-1.5, Math.min(1.5, curve)) * MAX_TILT * RAD;
  const wm = club.spin * RPM * (0.45 + 0.55 * power) * spinLie;
  const rx = -dz, rz = dx;
  return {
    v,
    w: { x: rx * Math.cos(tilt) * wm, y: -Math.sin(tilt) * wm, z: rz * Math.cos(tilt) * wm },
    state: 'air',
  };
}

export const CUP_DEPTH = 0.25;              // visual/physical cup depth (scaled like the ball)
const SLOPE_K = 5 / 7;                      // rolling solid sphere on an incline: a = 5/7 g sin(theta)

function sink(ball, h) {
  ball.state = 'holed';
  ball.p.x = h.pin[0]; ball.p.z = h.pin[1];
  ball.p.y = heightAt(h, h.pin[0], h.pin[1]) - CUP_DEPTH;
  ball.v.x = ball.v.y = ball.v.z = 0;
  return 'holed';
}

/**
 * Advance a ball one step. ball = {p, v, w (spin rad/s), state, landed}
 * state: 'air' | 'roll' | 'stop' | 'water' | 'holed'
 * Returns an event string on notable events ('bounce', 'tree', 'land', 'lip', ...) or null.
 */
export function stepBall(ball, h, wind, dt, trees) {
  const { p, v, w } = ball;
  let event = null;
  if (ball.state === 'air') {
    const ground0 = heightAt(h, p.x, p.z);
    const ws = wind ? windScale(p.y - ground0) : 0;
    const rx = v.x - (wind ? wind.x * ws : 0), ry = v.y, rz = v.z - (wind ? wind.z * ws : 0);
    const sp = Math.hypot(rx, ry, rz) || 1e-6;
    const wm = Math.hypot(w.x, w.y, w.z);
    const { cd, cl } = aero(BALL_R * wm / sp);
    // drag: opposite the air-relative velocity
    let ax = -AERO_K * cd * sp * rx, ay = -AERO_K * cd * sp * ry, az = -AERO_K * cd * sp * rz;
    // lift: along (w x v_rel)
    if (wm > 1) {
      const lx = w.y * rz - w.z * ry, ly = w.z * rx - w.x * rz, lz = w.x * ry - w.y * rx;
      const ln = Math.hypot(lx, ly, lz) || 1;
      const L = AERO_K * cl * sp * sp / ln;
      ax += lx * L; ay += ly * L; az += lz * L;
    }
    ay -= GRAVITY;
    v.x += ax * dt; v.y += ay * dt; v.z += az * dt;
    p.x += v.x * dt; p.y += v.y * dt; p.z += v.z * dt;
    const decay = Math.exp(-SPIN_DECAY * dt);
    w.x *= decay; w.y *= decay; w.z *= decay;

    if (trees && p.y - ground0 < 16) {
      for (const t of trees) {
        const dx = p.x - t.x, dz = p.z - t.z;
        const d = Math.hypot(dx, dz);
        const hy = p.y - (t.y || 0);
        if (d < t.r && hy < t.h && hy > (t.y0 ?? 1.2)) {
          // knocked down by the branches
          const nx = dx / (d || 1), nz = dz / (d || 1);
          p.x = t.x + nx * (t.r + 0.05); p.z = t.z + nz * (t.r + 0.05);
          v.x = nx * 2 + v.x * -0.15; v.z = nz * 2 + v.z * -0.15; v.y = Math.min(v.y, 0) * 0.3;
          w.x *= 0.1; w.y *= 0.1; w.z *= 0.1;
          event = 'tree';
          break;
        }
      }
    }

    const gy = heightAt(h, p.x, p.z);
    if (p.y <= gy) {
      const { gx, gz } = slopeAt(h, p.x, p.z);
      const nl = Math.hypot(gx, 1, gz);
      const nx = -gx / nl, ny = 1 / nl, nz = -gz / nl;          // surface normal
      const vn = v.x * nx + v.y * ny + v.z * nz;
      p.y = gy;
      if (vn < 0) {
        const sname = surfaceAt(h, p.x, p.z);
        if (sname === 'water' || sname === 'lava') { ball.state = 'water'; ball.hazard = sname; return 'water'; }
        if (!ball.landed) { ball.landed = { x: p.x, z: p.z }; event = 'land'; }
        const vin = -vn;
        if (Math.hypot(p.x - h.pin[0], p.z - h.pin[1]) < CUP_R && vin < 7) return sink(ball, h);  // dunk!
        const s = SURFACES[sname];
        // tangential velocity along the slope, reduced by friction and backspin
        let tx = v.x - vn * nx, ty = v.y - vn * ny, tz = v.z - vn * nz;
        const vt = Math.hypot(tx, ty, tz);
        if (vt > 1e-6) {
          const vh = Math.hypot(v.x, v.z) || 1e-6;
          const back = (w.x * -v.z + w.z * v.x) / vh;
          let nvt = vt - s.fric * (1 + s.rest) * vin - s.check * BALL_R * Math.max(0, back);
          nvt = Math.max(nvt, s.spinBack ? -0.15 * vt : 0);
          tx *= nvt / vt; ty *= nvt / vt; tz *= nvt / vt;
        }
        w.x *= 0.25; w.y *= 0.25; w.z *= 0.25;
        const vout = vin * s.rest;
        if (vout > 0.8) {
          v.x = tx + nx * vout; v.y = ty + ny * vout; v.z = tz + nz * vout;
          event = event || 'bounce';
        } else {
          v.x = tx; v.z = tz; v.y = 0; ball.state = 'roll';
        }
      }
    }
  } else if (ball.state === 'roll') {
    const sname = surfaceAt(h, p.x, p.z);
    if (sname === 'water' || sname === 'lava') { ball.state = 'water'; ball.hazard = sname; return 'water'; }
    const s = SURFACES[sname];
    const { gx, gz } = slopeAt(h, p.x, p.z);
    let sax = -SLOPE_K * GRAVITY * gx, saz = -SLOPE_K * GRAVITY * gz;   // pull downhill
    const sp = Math.hypot(v.x, v.z);
    // Gentle "gravity" toward the cup: only near the rim and only for slow balls
    // (fades out completely above CUP_PULL_VMAX), so it helps dying putts without steering real strokes.
    const pdx = h.pin[0] - p.x, pdz = h.pin[1] - p.z, pd = Math.hypot(pdx, pdz);
    if (pd < CUP_PULL_R && pd > 1e-4 && sp < CUP_PULL_VMAX) {
      const a = CUP_PULL_A * (1 - sp / CUP_PULL_VMAX) * Math.min(1, (CUP_PULL_R - pd) / (CUP_PULL_R - CUP_R));
      sax += pdx / pd * a; saz += pdz / pd * a;
    }
    const slopeA = Math.hypot(sax, saz);
    const onGreen = sname === 'green';
    if (sp < (onGreen ? SETTLE.vGreen : SETTLE.v) && !(onGreen && pd < SETTLE.cupFree)) ball.creepT = (ball.creepT || 0) + dt;
    else ball.creepT = 0;
    const settling = ball.creepT > (onGreen ? SETTLE.tGreen : SETTLE.t);
    const dec = s.a0 + s.ac * sp + (settling ? SETTLE.extra : 0);
    let resting = false;
    if (sp < dec * dt + 0.02) {
      // nearly stopped: stays put unless the slope beats the grass resistance
      if (slopeA <= s.a0 || settling) resting = true;
      else { const k = (slopeA - s.a0) / slopeA; v.x += sax * k * dt; v.z += saz * k * dt; }
    } else {
      v.x += (sax - dec * v.x / sp) * dt;
      v.z += (saz - dec * v.z / sp) * dt;
    }
    if (!resting) { p.x += v.x * dt; p.z += v.z * dt; }
    p.y = heightAt(h, p.x, p.z);

    // The cup: slow enough -> drops in; too fast -> lips out (deflected and slowed).
    const dc = Math.hypot(p.x - h.pin[0], p.z - h.pin[1]);
    if (dc < CUP_R) {
      const spn = Math.hypot(v.x, v.z);
      if (spn < 1.9 * (1 - 0.55 * (dc / CUP_R) ** 2)) return sink(ball, h);
      if (!ball.lipped) {
        ball.lipped = true;
        const cx = h.pin[0] - p.x, cz = h.pin[1] - p.z;
        const side = Math.sign(v.x * cz - v.z * cx) || 1;
        const ang = side * (0.3 + 0.6 * (1 - dc / CUP_R));
        const c = Math.cos(ang), sn = Math.sin(ang);
        const nvx = (v.x * c - v.z * sn) * 0.6, nvz = (v.x * sn + v.z * c) * 0.6;
        v.x = nvx; v.z = nvz;
        event = 'lip';
      }
    } else if (dc > CUP_R * 1.6) ball.lipped = false;

    if (resting) { v.x = v.z = 0; ball.state = 'stop'; return 'stop'; }
  }
  return event;
}

/** Speed and spin multipliers for a shot from a given lie with a given club. */
export function lieFor(sname, club) {
  const s = SURFACES[sname] || SURFACES.fairway;
  if (sname === 'sand' && club.id === 'sw') return { lie: 0.9, spinLie: 0.8 };
  return { lie: s.lie, spinLie: s.spinLie };
}

/** Simulate a whole shot (no wind/curve by default). Returns carry & stop points. */
export function simulateShot(h, from, club, power, aim, lie = 1, wind = null, curve = 0, spinLie = 1, stats = null) {
  const L = launch(club, power, aim, lie, curve, spinLie);
  const ball = { p: { x: from.x, y: heightAt(h, from.x, from.z), z: from.z }, ...L, landed: null };
  const path = stats && stats.path;
  const dt = 1 / 120;
  let t = 0, apex = 0, landT = 0, landAngle = 0;
  for (let i = 0; i < 120 * 40 && (ball.state === 'air' || ball.state === 'roll'); i++) {
    const vy = ball.v.y, vh = Math.hypot(ball.v.x, ball.v.z);
    const had = !!ball.landed;
    stepBall(ball, h, wind, dt, null);
    t += dt; apex = Math.max(apex, ball.p.y);
    if (path && !ball.landed && i % 4 === 0) path.push({ x: ball.p.x, y: ball.p.y, z: ball.p.z });
    if (!had && ball.landed) { landT = t; landAngle = Math.atan2(-vy, vh) / RAD; }
  }
  if (stats) Object.assign(stats, { apex, hang: landT, landAngle });
  const land = ball.landed || { x: ball.p.x, z: ball.p.z };
  return { land, stop: { x: ball.p.x, z: ball.p.z }, state: ball.state };
}

/** Flat-ground carry/total distances for each club at full power (for auto club pick). */
const FLAT = { name: 'flat', par: 0, tee: [0, -1000], pin: [9999, 9999], path: [[0, -1000], [0, 3000]],
  fairways: [{ path: [[0, -1000], [0, 3000]], width: 400 }], green: { c: [9999, 9999], r: 1 }, bunkers: [], water: [] };
export const CLUB_DISTANCES = CLUBS.map(c => {
  const r = simulateShot(FLAT, { x: 0, z: 0 }, c, 1, 0);
  return { carry: r.land.z, total: r.stop.z };
});

export function pickClub(h, ballPos, onGreen, target = null) {
  if (onGreen) return CLUBS.length - 1;
  const d = Math.hypot(h.pin[0] - ballPos.x, h.pin[1] - ballPos.z);
  if (d < 12) return CLUBS.length - 1;
  if (target && !target.pin) {
    // laying up to a point round a dogleg: the longest club that won't run through it
    const dt = Math.hypot(target.x - ballPos.x, target.z - ballPos.z);
    for (let i = 0; i < CLUBS.length - 1; i++) if (CLUB_DISTANCES[i].total <= dt * 1.04) return i;
    return CLUBS.length - 2;
  }
  for (let i = CLUBS.length - 2; i >= 0; i--) {
    if (CLUB_DISTANCES[i].total >= d * 0.97) return i;
  }
  return 0;
}

export function scoreName(strokes, par) {
  if (strokes === 1) return 'Hole in One!';
  const d = strokes - par;
  return ({ '-3': 'Albatross!', '-2': 'Eagle!', '-1': 'Birdie!', '0': 'Par', '1': 'Bogey', '2': 'Double Bogey', '3': 'Triple Bogey' })[d] ?? `+${d}`;
}

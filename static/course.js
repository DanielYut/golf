// Course data + ball physics. Pure JS (no three.js) so it can be tested in Node.
// World units are metres. y is up; holes run roughly toward +z.

// speed = ball speed (m/s), launch = launch angle (deg), spin = backspin (rpm) at full power:
// a strong amateur's numbers (driver 157 mph, 7 iron 114 mph), carrying 222 / 146 m.
export const CLUBS = [
  { id: 'driver', name: 'Driver', speed: 70, launch: 12.5, spin: 2700 },
  { id: '3w', name: '3 Wood', speed: 64.8, launch: 11.5, spin: 3700 },
  { id: '5i', name: '5 Iron', speed: 57.2, launch: 13.5, spin: 5300 },
  { id: '7i', name: '7 Iron', speed: 50.9, launch: 16.5, spin: 6800 },
  { id: '9i', name: '9 Iron', speed: 43.9, launch: 21, spin: 8500 },
  { id: 'pw', name: 'Wedge', speed: 38.8, launch: 27, spin: 9300 },
  { id: 'sw', name: 'Sand Wedge', speed: 30.6, launch: 32, spin: 10000 },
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
    // a windmill splits the fairway; the barn guards the outside of the corner; a narrow cut-off runs inside
    props: [{ k: 'hay', s: 60, off: -24 }, { k: 'cow', s: 118, off: 30, yaw: 30 }, { k: 'cow', s: 124, off: 35, yaw: 100 }, { k: 'balloon', s: 185, off: -6 }, { k: 'scarecrow', s: 95, off: -21 }, { k: 'windmill', s: 150, off: 0 }, { k: 'barn', s: 214, off: 40, yaw: -20 }, { k: 'rock', s: 95, off: 22 }, { k: 'rock', s: 240, off: 26, size: 1.3 }],
    routes: [{ pts: [[110, -8], [170, -30], [236, -12]], fw: 14 }],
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
    // carry the lake, or take the long way round on the right past the boulders
    props: [{ k: 'balloon', s: 70, off: 34 }, { k: 'hay', s: 30, off: 24 }, { k: 'cow', s: 34, off: -30, yaw: 70 }, { k: 'scarecrow', s: 120, off: 26 }, { k: 'boulder', s: 50, off: -26 }, { k: 'rock', s: 100, off: 30 }, { k: 'rock', s: 112, off: 34, size: 0.8 }],
    routes: [{ pts: [[22, -6], [58, -44], [104, -42], [128, -14]], fw: 16 }],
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
    // three ways to the green: the S-bend, a cut over the barnyard, or threading the windmills
    props: [{ k: 'hay', s: 100, off: 20 }, { k: 'hay', s: 367, off: -21 }, { k: 'cow', s: 240, off: -30, yaw: 40 }, { k: 'cow', s: 246, off: -26, yaw: -20 }, { k: 'balloon', s: 230, off: 12 }, { k: 'scarecrow', s: 140, off: 26 }, { k: 'barn', s: 178, off: 36, yaw: -15 }, { k: 'windmill', s: 290, off: 10 }, { k: 'windmill', s: 330, off: -12 },
            { k: 'wall', s: 410, off: 0, size: 1.2 }],
    routes: [{ pts: [[150, -4], [215, 44], [292, 40]], fw: 16 }],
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
    // a dry-stone wall across the hole: fly it, or bounce off it
    props: [{ k: 'hay', s: 28, off: -18 }, { k: 'scarecrow', s: 86, off: 15 }, { k: 'balloon', s: 64, off: 4 }, { k: 'cow', s: 45, off: -22, yaw: 50 }, { k: 'wall', s: 62, off: -6, size: 1.1 }, { k: 'rock', s: 38, off: 12 }, { k: 'windmill', s: 112, off: -34 }],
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
    // rock pillars frame the oasis; a long bail-out path runs to a drop zone on the left
    props: [{ k: 'saguaro', s: 30, off: -14 }, { k: 'saguaro', s: 58, off: 24 }, { k: 'arch', s: 84, off: 48 }, { k: 'cairn', s: 50, off: -24 }, { k: 'butte', s: 88, off: -54, size: 0.8 }, { k: 'butte', s: 120, off: 58, size: 0.7 }, { k: 'rock', s: 40, off: 14 }],
    routes: [{ pts: [[20, 4], [62, 46], [108, 50]], fw: 14 }],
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
    // a towering butte on the inside of the dogleg: go round it, or launch over for a short way in
    props: [{ k: 'arch', s: 92, off: 0 }, { k: 'saguaro', s: 150, off: -20 }, { k: 'saguaro', s: 262, off: 20 }, { k: 'cairn', s: 205, off: -10 }, { k: 'saguaro', s: 60, off: 18 }, { k: 'butte', s: 178, off: 34 }, { k: 'rock', s: 120, off: -18 }, { k: 'rock', s: 240, off: -26, size: 1.4 }],
    routes: [{ pts: [[110, 6], [170, 62], [232, 40]], fw: 16 }],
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
    // rock spires stand in the wash; a high road on the left skirts it
    props: [{ k: 'saguaro', s: 70, off: -16 }, { k: 'arch', s: 196, off: 40 }, { k: 'cairn', s: 280, off: -14 }, { k: 'saguaro', s: 110, off: 12 }, { k: 'spire', s: 148, off: 6, size: 1.2 }, { k: 'spire', s: 152, off: -22 }, { k: 'boulder', s: 250, off: 14 }],
    routes: [{ pts: [[40, 8], [150, 46], [240, 30], [290, 6]], fw: 18 }],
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
    // a ridge of boulders down the middle makes twin lanes; a butte on the far bend
    props: [{ k: 'saguaro', s: 80, off: 14 }, { k: 'saguaro', s: 112, off: -16 }, { k: 'arch', s: 425, off: 0 }, { k: 'cairn', s: 180, off: 10 }, { k: 'cairn', s: 186, off: -12 }, { k: 'boulder', s: 240, off: 0 }, { k: 'boulder', s: 268, off: 2, size: 0.9 }, { k: 'boulder', s: 296, off: -1 },
            { k: 'butte', s: 372, off: -44, size: 0.7 }],
    routes: [{ pts: [[205, 2], [240, 20], [300, 20], [335, 0]], fw: 14 }, { pts: [[205, -2], [240, -20], [300, -20], [335, 0]], fw: 14 }],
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
    // a log cabin in the corner; brave players carry the woods straight at the bowl
    props: [{ k: 'pumpkins', s: 70, off: -18 }, { k: 'logpile', s: 150, off: -22, yaw: 20 }, { k: 'scarecrow', s: 58, off: 16 }, { k: 'pumpkins', s: 282, off: -16 }, { k: 'balloon', s: 170, off: 0 }, { k: 'cabin', s: 186, off: -38, yaw: 30 }, { k: 'boulder', s: 112, off: 20 }, { k: 'rock', s: 250, off: 20 }],
    routes: [{ pts: [[120, 4], [200, 40], [270, 18]], fw: 14 }],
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
    // a boulder in the middle of the landing zone; a cabin by the second creek
    props: [{ k: 'logpile', s: 118, off: 18 }, { k: 'pumpkins', s: 252, off: 14 }, { k: 'scarecrow', s: 60, off: -14 }, { k: 'balloon', s: 165, off: -4 }, { k: 'boulder', s: 200, off: 2, size: 1.2 }, { k: 'cabin', s: 300, off: 34, yaw: -20 }, { k: 'rock', s: 90, off: -20 }],
    routes: [{ pts: [[150, -10], [220, -36], [290, -18]], fw: 14 }],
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
    // boulders on the slope below the peak
    props: [{ k: 'cairn', s: 40, off: 10 }, { k: 'cairn', s: 140, off: 12 }, { k: 'skilift', s: 110, off: -42 }, { k: 'cairn', s: 60, off: 22 }, { k: 'boulder', s: 70, off: -4 }, { k: 'rock', s: 98, off: 14, size: 1.3 }, { k: 'rock', s: 88, off: -22 }, { k: 'boulder', s: 120, off: 24, size: 0.8 }],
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
    // cut the corner over the lake, or take the long lane on the left past the cabin
    props: [{ k: 'balloon', s: 232, off: -44 }, { k: 'logpile', s: 120, off: -22 }, { k: 'pumpkins', s: 382, off: 20 }, { k: 'scarecrow', s: 60, off: 18 }, { k: 'pumpkins', s: 302, off: -14 }, { k: 'cabin', s: 250, off: 44, yaw: 10 }, { k: 'rock', s: 160, off: -20 }, { k: 'boulder', s: 330, off: 22 }],
    routes: [{ pts: [[170, 8], [240, 34], [330, 26], [390, 4]], fw: 16 }],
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
    // an old wall with a gap in the middle crosses the fairway; the lighthouse marks the turn
    props: [{ k: 'cairn', s: 90, off: -16 }, { k: 'boat', s: 282, off: 38, yaw: 70 }, { k: 'cairn', s: 200, off: 20 }, { k: 'ruins', s: 124, off: -30, yaw: 15 }, { k: 'wall', s: 150, off: 14 }, { k: 'wall', s: 150, off: -14 }, { k: 'lighthouse', s: 222, off: -48 }],
    routes: [{ pts: [[80, 10], [180, 40], [270, 24]], fw: 16 }],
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
    // the lighthouse stands between the green and the sea: hit it and you might get lucky
    props: [{ k: 'boat', s: 96, off: -23, yaw: 30 }, { k: 'cairn', s: 40, off: 14 }, { k: 'cairn', s: 110, off: 16 }, { k: 'ruins', s: 60, off: 30, yaw: -20 }, { k: 'lighthouse', s: 150, off: -20 }, { k: 'rock', s: 70, off: 18 }, { k: 'rock', s: 76, off: -16 }],
    routes: [{ pts: [[20, 4], [70, 30], [130, 26]], fw: 14 }],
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
    // a wall across the left half: carry it, or take the right lane
    props: [{ k: 'cairn', s: 60, off: -14 }, { k: 'ruins', s: 194, off: -32, yaw: 30 }, { k: 'cairn', s: 290, off: 8 }, { k: 'boat', s: 170, off: 32, yaw: -40 }, { k: 'wall', s: 130, off: 10, size: 1.4 }, { k: 'rock', s: 250, off: -14 }, { k: 'lighthouse', s: 330, off: 70, size: 0.8 }],
    routes: [{ pts: [[70, -12], [160, -30], [240, -18]], fw: 16 }],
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
    // the clubhouse wall and lighthouse watch the last hole; a cliff-top lane on the left
    props: [{ k: 'ruins', s: 120, off: -24 }, { k: 'cairn', s: 200, off: -14 }, { k: 'boat', s: 420, off: 30, yaw: 60 }, { k: 'balloon', s: 300, off: 2 }, { k: 'lighthouse', s: 262, off: -44 }, { k: 'wall', s: 340, off: -12, size: 1.2 }, { k: 'rock', s: 160, off: 18 }],
    routes: [{ pts: [[140, 10], [250, 40], [380, 24]], fw: 18 }],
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
    // igloos on both banks; a long way round on the left avoids the ice
    props: [{ k: 'crystal', s: 112, off: 34 }, { k: 'crystal', s: 118, off: -30 }, { k: 'skilift', s: 50, off: -26 }, { k: 'snowman', s: 128, off: -24 }, { k: 'igloo', s: 72, off: -34 }, { k: 'igloo', s: 96, off: 34, size: 0.8 }, { k: 'snowman', s: 40, off: 12 }],
    routes: [{ pts: [[18, 4], [60, 46], [112, 42], [130, 14]], fw: 14 }],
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
    // an igloo village inside the corner, a boulder in the fairway
    props: [{ k: 'crystal', s: 100, off: -18 }, { k: 'skilift', s: 60, off: 24 }, { k: 'skilift', s: 284, off: -30 }, { k: 'crystal', s: 282, off: 14 }, { k: 'snowman', s: 90, off: 16 }, { k: 'igloo', s: 176, off: 30 }, { k: 'igloo', s: 196, off: 42, size: 0.8 }, { k: 'boulder', s: 222, off: -8 },
            { k: 'snowman', s: 146, off: -17 }],
    routes: [{ pts: [[120, 6], [180, 56], [250, 46]], fw: 14 }],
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
    // an igloo splits the first landing zone; the frozen lake is the shortcut
    props: [{ k: 'crystal', s: 100, off: -16 }, { k: 'skilift', s: 300, off: -54 }, { k: 'snowman', s: 420, off: 14 }, { k: 'balloon', s: 282, off: 20 }, { k: 'crystal', s: 196, off: 18 }, { k: 'igloo', s: 140, off: 0, size: 1.1 }, { k: 'boulder', s: 360, off: 12 }, { k: 'snowman', s: 250, off: -14 }],
    routes: [{ pts: [[200, -8], [270, -40], [360, -30]], fw: 14 }],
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
    // an igloo right on the line: fly it or curve round it
    props: [{ k: 'crystal', s: 42, off: -16 }, { k: 'crystal', s: 48, off: 16, size: 0.8 }, { k: 'skilift', s: 20, off: -20 }, { k: 'igloo', s: 58, off: 0, size: 0.8 }, { k: 'snowman', s: 30, off: 8 }, { k: 'snowman', s: 34, off: -8, size: 0.8 }],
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
    // obsidian spikes around the moat
    props: [{ k: 'lavarock', s: 40, off: -16 }, { k: 'geyser', s: 70, off: 20 }, { k: 'geyser', s: 76, off: -22 }, { k: 'lavarock', s: 30, off: 18, size: 0.7 }, { k: 'spire', s: 84, off: 40 }, { k: 'spire', s: 86, off: -48, size: 1.2 }, { k: 'spire', s: 150, off: 46, size: 0.8 }, { k: 'rock', s: 50, off: 12 }],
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
    // a smoking volcano on the inside of the corner; spikes guard the fairway
    props: [{ k: 'geyser', s: 60, off: -18 }, { k: 'lavarock', s: 150, off: 18 }, { k: 'ruins', s: 282, off: -30 }, { k: 'lavarock', s: 180, off: -20 }, { k: 'geyser', s: 260, off: 14 }, { k: 'volcano', s: 230, off: 56 }, { k: 'spire', s: 240, off: -10 }, { k: 'spire', s: 92, off: 16, size: 0.8 }],
    routes: [{ pts: [[150, -6], [220, -36], [280, -22]], fw: 14 }],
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
    // a field of spikes; the long way round the outside is safer
    props: [{ k: 'geyser', s: 60, off: 16 }, { k: 'lavarock', s: 282, off: 14 }, { k: 'ruins', s: 80, off: -24 }, { k: 'geyser', s: 220, off: -18 }, { k: 'spire', s: 120, off: 8 }, { k: 'spire', s: 135, off: -6 }, { k: 'spire', s: 152, off: 12, size: 1.2 }, { k: 'boulder', s: 250, off: -12 }],
    routes: [{ pts: [[100, -10], [190, -44], [260, -30]], fw: 16 }],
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
    // the volcano itself sits in the middle of the hole: left of it or right of it
    props: [{ k: 'geyser', s: 100, off: -16 }, { k: 'lavarock', s: 120, off: 18 }, { k: 'ruins', s: 440, off: -28 }, { k: 'lavarock', s: 250, off: 0 }, { k: 'geyser', s: 372, off: 0 }, { k: 'volcano', s: 300, off: 0, size: 0.65 }, { k: 'spire', s: 205, off: 20 }, { k: 'spire', s: 425, off: -22 }],
    routes: [{ pts: [[200, 8], [270, 36], [330, 36], [410, 6]], fw: 16 }, { pts: [[200, -8], [270, -36], [330, -36], [410, -6]], fw: 16 }],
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
    // roll it through the torii gate, or fly over; lanterns by the pond
    props: [{ k: 'bamboo', s: 30, off: -16 }, { k: 'bamboo', s: 70, off: 24 }, { k: 'bell', s: 58, off: 26 }, { k: 'bamboo', s: 36, off: 18, size: 0.8 }, { k: 'torii', s: 48, off: 0 }, { k: 'lantern', s: 86, off: 20 }, { k: 'lantern', s: 100, off: 10 }, { k: 'rock', s: 70, off: -18 }],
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
    // the pagoda guards the inside of the corner; a garden path cuts behind it
    props: [{ k: 'bamboo', s: 100, off: -20 }, { k: 'bell', s: 120, off: 26 }, { k: 'bamboo', s: 282, off: 16 }, { k: 'bamboo', s: 60, off: 16 }, { k: 'pagoda', s: 214, off: 34 }, { k: 'lantern', s: 150, off: -12 }, { k: 'lantern', s: 260, off: -14 }, { k: 'torii', s: 290, off: 0 }],
    routes: [{ pts: [[130, 4], [205, 56], [270, 30]], fw: 14 }],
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
    // zen stones in the raked sand
    props: [{ k: 'bamboo', s: 40, off: -18 }, { k: 'bamboo', s: 44, off: 18 }, { k: 'lantern', s: 30, off: 10 }, { k: 'lantern', s: 30, off: -10 }, { k: 'rock', s: 48, off: -10 }, { k: 'rock', s: 60, off: 10, size: 1.2 }, { k: 'rock', s: 66, off: 6, size: 0.6 }, { k: 'lantern', s: 82, off: -14 }],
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
    // a path of torii gates up to the temple; a second path through the garden on the left
    props: [{ k: 'bamboo', s: 50, off: -18 }, { k: 'bell', s: 320, off: -30 }, { k: 'bamboo', s: 180, off: -20 }, { k: 'lantern', s: 425, off: 12 }, { k: 'lantern', s: 425, off: -12 }, { k: 'balloon', s: 300, off: 10 }, { k: 'torii', s: 100, off: 0 }, { k: 'torii', s: 250, off: 0 }, { k: 'pagoda', s: 395, off: -36 }, { k: 'lantern', s: 200, off: 14 },
            { k: 'lantern', s: 200, off: -14 }],
    routes: [{ pts: [[60, 6], [160, 44], [270, 40], [340, 12]], fw: 14 }],
    seed: 167,
    // uphill toward the temple, two-tier green
    terrain: { amp: 1.5, rise: 7, greenLift: 0.7, greenSlope: [-0.01, 0.012], tier: { n: [0.3, 1], h: 0.35 } },
  },
  // ---- Candy Kingdom (mint fairways, pink frosting rough, sugar bunkers, a chocolate river) ----
  {
    name: 'Gumdrop Lane', par: 4, theme: 'candy',
    bend: [{ s: 190, deg: 35 }],
    tee: [0, 0], pin: [0, 338],
    path: [[0, 0], [0, 190], [0, 338]],
    fairways: [{ path: [[0, 25], [0, 190], [0, 322]], width: 34 }],
    green: { c: [0, 341], r: 15 },
    bunkers: [[-22, 196, 7], [-18, 334, 5], [17, 350, 5]],
    water: [{ c: [-36, 262], rx: 15, rz: 26 }],
    // roll under the candy-cane arch, pick a gap in the gumdrops; cut the corner past the gingerbread house
    props: [{ k: 'lollipop', s: 52, off: 18 }, { k: 'lollipop', s: 64, off: -18 }, { k: 'candycane', s: 110, off: 0 },
            { k: 'gumdrop', s: 158, off: 7 }, { k: 'gumdrop', s: 172, off: -9, size: 0.8 }, { k: 'gumdrop', s: 186, off: 4, size: 0.7 },
            { k: 'gingerhouse', s: 206, off: 56, yaw: 20 }, { k: 'jellybeans', s: 300, off: 4 }, { k: 'cupcake', s: 300, off: -18 },
            { k: 'icecream', s: 236, off: -22 }],
    routes: [{ pts: [[128, 6], [200, 34], [282, 18]], fw: 14 }],
    seed: 171,
    terrain: { amp: 1.4, rise: 2, greenLift: 0.7, greenSlope: [0.015, -0.012] },
  },
  {
    name: 'Chocolate River', par: 3, theme: 'candy',
    tee: [0, 0], pin: [-6, 152],
    path: [[0, 0], [-6, 152]],
    fairways: [{ path: [[0, 8], [0, 24]], width: 18 }, { path: [[-3, 112], [-5, 140]], width: 22 }],
    green: { c: [-6, 154], r: 13 },
    bunkers: [[10, 162, 4.5], [-22, 148, 4], [-4, 172, 4]],
    water: [{ c: [-2, 92], rx: 64, rz: 7 }],
    // fly through the donut and over the river; ice-cream cones guard the far bank
    props: [{ k: 'macaron', s: 34, off: 14 }, { k: 'macaron', s: 38, off: -14, size: 0.8 }, { k: 'donut', s: 58, off: 0, size: 1.3 },
            { k: 'icecream', s: 118, off: 18 }, { k: 'icecream', s: 124, off: -20, size: 1.1 }, { k: 'cookie', s: 140, off: 26, yaw: 30 },
            { k: 'chocobar', s: 106, off: -38, yaw: 70 }, { k: 'lollipop', s: 150, off: 26 }],
    seed: 173,
    terrain: { amp: 1.0, rise: 2, greenLift: 0.6, greenSlope: [-0.016, 0.01] },
  },
  {
    name: 'Sugar Rush', par: 5, theme: 'candy',
    bend: [{ s: 160, deg: -30 }, { s: 360, deg: 40 }],
    tee: [0, 0], pin: [0, 500],
    path: [[0, 0], [0, 160], [0, 360], [0, 500]],
    fairways: [{ path: [[0, 25], [0, 160], [0, 360], [0, 486]], width: 34 }],
    green: { c: [0, 503], r: 16 },
    bunkers: [[-22, 168, 7], [24, 372, 6], [-18, 494, 5], [19, 514, 5]],
    water: [{ c: [34, 110], rx: 13, rz: 22 }, { c: [-40, 420], rx: 14, rz: 20 }],
    // a chocolate bar and a layer cake split the middle into twin lanes; a candy-cane arch before the green
    props: [{ k: 'lollipop', s: 40, off: 18 }, { k: 'lollipop', s: 46, off: -18 }, { k: 'cupcake', s: 128, off: -22 },
            { k: 'chocobar', s: 236, off: 0, yaw: 90 }, { k: 'cake', s: 296, off: 0 }, { k: 'jellybeans', s: 196, off: 24 },
            { k: 'gumdrop', s: 384, off: 15 }, { k: 'gumdrop', s: 392, off: -14, size: 0.8 }, { k: 'candycane', s: 452, off: 0 },
            { k: 'gingerhouse', s: 336, off: -48, yaw: -30 }, { k: 'macaron', s: 470, off: 22 }],
    routes: [{ pts: [[200, 3], [236, 20], [296, 20], [330, 0]], fw: 14 }, { pts: [[200, -3], [236, -20], [296, -20], [330, 0]], fw: 14 }],
    seed: 179,
    terrain: { amp: 1.8, rise: 4, greenLift: 0.7, greenSlope: [0.012, 0.016], tier: { n: [0, 1], h: 0.3 } },
  },
  {
    name: 'Donut Isle', par: 3, theme: 'candy',
    tee: [0, 0], pin: [0, 136],
    path: [[0, 0], [0, 136]],
    fairways: [{ path: [[0, 8], [0, 24]], width: 18 }],
    green: { c: [0, 136], r: 13 },
    bunkers: [[-10, 147, 3.5]],
    water: [{ c: [0, 132], rx: 32, rz: 30, isle: { c: [0, 135], r: 16 } }],
    // an island green in a chocolate lake, through a giant donut; treats all round the shore
    props: [{ k: 'lollipop', s: 26, off: 14 }, { k: 'lollipop', s: 30, off: -14, size: 0.85 }, { k: 'donut', s: 66, off: 0, size: 1.2 },
            { k: 'cookie', s: 104, off: 38, yaw: -20 }, { k: 'cupcake', s: 100, off: -38 }, { k: 'cake', s: 136, off: -46 },
            { k: 'jellybeans', s: 128, off: 42 }, { k: 'icecream', s: 150, off: 44 }],
    seed: 181,
    terrain: { amp: 0.8, rise: 1, greenLift: 0.8, greenSlope: [0.01, -0.018] },
  },

  // ---- Maya Jungle (rainforest, a turquoise cenote, ball court, step pyramids) ----
  {
    name: 'Sacred Cenote', par: 3, theme: 'maya',
    tee: [0, 0], pin: [4, 162],
    path: [[0, 0], [4, 162]],
    fairways: [{ path: [[0, 8], [0, 26]], width: 18 }, { path: [[2, 128], [3, 148]], width: 22 }],
    green: { c: [4, 164], r: 14 },
    bunkers: [[20, 172, 4.5], [-12, 180, 4], [-14, 150, 4]],
    water: [{ c: [2, 98], rx: 24, rz: 24 }],
    // over the round cenote through a corbel arch; stelae and fire bowls at the tee
    props: [{ k: 'stela', s: 30, off: 12 }, { k: 'stela', s: 30, off: -12 }, { k: 'brazier', s: 18, off: 9 }, { k: 'brazier', s: 18, off: -9 },
            { k: 'mayaarch', s: 56, off: 0 }, { k: 'jaguar', s: 134, off: 24, yaw: -90 }, { k: 'macaw', s: 140, off: -24 },
            { k: 'shrine', s: 200, off: -32, yaw: 20 }],
    seed: 191,
    terrain: { amp: 1.4, rise: 3, greenLift: 0.6, greenSlope: [-0.012, 0.018] },
  },
  {
    name: 'Serpent Stair', par: 4, theme: 'maya',
    bend: [{ s: 200, deg: -40 }],
    tee: [0, 0], pin: [0, 344],
    path: [[0, 0], [0, 200], [0, 344]],
    fairways: [{ path: [[0, 25], [0, 200], [0, 330]], width: 32 }],
    green: { c: [0, 347], r: 15 },
    bunkers: [[22, 210, 7], [-20, 340, 5], [18, 356, 5]],
    water: [{ c: [30, 262], rx: 14, rz: 18 }],
    // feathered-serpent heads guard the fairway; a pyramid fills the inside of the corner (go round it, or over the jungle)
    props: [{ k: 'serpent', s: 140, off: 18 }, { k: 'serpent', s: 140, off: -18 }, { k: 'pyramid', s: 214, off: -64, size: 0.7 },
            { k: 'macaw', s: 86, off: -20 }, { k: 'stela', s: 60, off: 18 }, { k: 'jaguar', s: 292, off: -24, yaw: 90 },
            { k: 'brazier', s: 314, off: 14 }, { k: 'brazier', s: 314, off: -14 }, { k: 'sunstone', s: 334, off: 32 }],
    routes: [{ pts: [[152, -8], [205, -30], [270, -14]], fw: 14 }],
    seed: 193,
    terrain: { amp: 1.6, rise: 5, greenLift: 0.7, greenSlope: [0.016, -0.01] },
  },
  {
    name: 'Ball Court', par: 4, theme: 'maya',
    bend: [{ s: 236, deg: 28 }],
    tee: [0, 0], pin: [0, 372],
    path: [[0, 0], [0, 236], [0, 372]],
    fairways: [{ path: [[0, 25], [0, 236], [0, 358]], width: 32 }],
    green: { c: [0, 375], r: 15 },
    bunkers: [[-20, 168, 6], [20, 250, 6], [-18, 384, 5], [16, 364, 4.5]],
    water: [{ c: [-30, 290], rx: 12, rz: 16 }],
    // the landing zone runs between the walls of an ancient ball court; the safe lane goes round it on the left
    props: [{ k: 'stela', s: 96, off: 17 }, { k: 'stela', s: 96, off: -17 }, { k: 'brazier', s: 186, off: 8 }, { k: 'brazier', s: 186, off: -8 },
            { k: 'ballcourt', s: 212, off: 0 }, { k: 'jaguar', s: 150, off: -20 }, { k: 'shrine', s: 300, off: 42, yaw: -20 },
            { k: 'macaw', s: 330, off: -22 }, { k: 'serpent', s: 60, off: 16 }],
    routes: [{ pts: [[150, 6], [212, 30], [272, 10]], fw: 14 }],
    seed: 197,
    terrain: { amp: 1.3, rise: 3, greenLift: 0.6, greenSlope: [-0.014, -0.014] },
  },
  {
    name: 'Pyramid Road', par: 5, theme: 'maya',
    bend: [{ s: 170, deg: 30 }, { s: 350, deg: -35 }],
    tee: [0, 0], pin: [0, 500],
    path: [[0, 0], [0, 170], [0, 350], [0, 500]],
    fairways: [{ path: [[0, 25], [0, 170], [0, 350], [0, 486]], width: 34 }],
    green: { c: [0, 503], r: 16 },
    bunkers: [[24, 180, 7], [-24, 362, 7], [-18, 494, 5], [18, 512, 5]],
    // a jungle river across the middle; the great pyramid beside the green
    water: [{ c: [0, 262], rx: 70, rz: 6 }, { c: [-46, 120], rx: 12, rz: 18 }],
    props: [{ k: 'mayaarch', s: 118, off: 0 }, { k: 'macaw', s: 150, off: 22 }, { k: 'stela', s: 214, off: 18 }, { k: 'stela', s: 214, off: -18 },
            { k: 'jaguar', s: 300, off: -22 }, { k: 'shrine', s: 320, off: 46, yaw: 10 }, { k: 'serpent', s: 432, off: 15 }, { k: 'serpent', s: 432, off: -15 },
            { k: 'brazier', s: 462, off: 18 }, { k: 'brazier', s: 462, off: -18 }, { k: 'pyramid', s: 470, off: 54, size: 0.85 }],
    routes: [{ pts: [[100, -12], [170, -34], [240, -28], [290, -6]], fw: 14 }],
    seed: 199,
    terrain: { amp: 1.8, rise: 6, greenLift: 0.7, greenSlope: [-0.012, 0.014], tier: { n: [0.3, 1], h: 0.3 } },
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

// ---------------------------------------------------------------------------
// Obstacles (`props`) and alternative routes (`routes`). Both are placed by [s, off]:
// s = metres along the centre line from the tee, off = metres sideways (+ = the golfer's
// left, i.e. toward +x on a hole running toward +z). They're resolved after the bends, so
// a prop at the corner of a dogleg stays at the corner.
//   props:  [{ k: 'windmill', s: 150, off: 0, size: 1, yaw: 0 }]  (yaw in degrees, relative to the hole)
//   routes: [{ pts: [[s, off], ...], fw: 18 }]  an extra mown corridor (with rough around it)
// Collision shapes in the prop's own frame (x = across, z = along the hole), metres at size 1:
//   dome: ellipsoid cap (r, h)   cone: truncated cone (r0 at the bottom, r1 at height h)
//   box: (hx, hz half sizes, y0..y1, optional ry: its own yaw in radians)   sph: sphere (r, centre height y)
//   cone h and every y0 are heights above the prop's base
// Boxes approximating a prism roof (gable): half-width `hw` across the slopes, half-length `hl` along
// the ridge, eaves at y0, ridge `hgt` higher; `ridge` is the local axis the ridge runs along.
function gableBoxes(hl, hw, y0, hgt, ridge, n = 3) {
  return Array.from({ length: n }, (_, i) => {
    const w = hw * (1 - (i + 0.5) / n), b = { t: 'box', y0: y0 + hgt * i / n, y1: y0 + hgt * (i + 1) / n };
    return ridge === 'x' ? { ...b, hx: hl, hz: w } : { ...b, hx: w, hz: hl };
  });
}
// Boxes approximating an upright disc facing along the hole (radius r, centre height y, half thickness t).
function discBoxes(r, y, t) {
  return [0.45, 0.8, 0.97].map(f => ({ t: 'box', hx: r * f, hz: t, y0: y - r * Math.sqrt(1 - f * f) - 0.05, y1: y + r * Math.sqrt(1 - f * f) + 0.05 }));
}
export const LIFT_SPAN = 40;   // metres between chairlift towers
export const PROP_KINDS = {
  rock:      { prims: [{ t: 'dome', r: 2.4, h: 1.8 }] },
  boulder:   { prims: [{ t: 'dome', r: 4.2, h: 3.6 }, { t: 'dome', x: 3.4, z: 1.6, r: 2.2, h: 1.6 }] },
  butte:     { prims: [{ t: 'cone', r0: 9, r1: 6.5, h: 22 }, { t: 'dome', y0: 22, r: 6.6, h: 0.8 }] },   // desert rock pillar
  // dry-stone wall: it follows the ground along its length, so it's six stretches each on its own ground
  wall:      { prims: [-7.5, -4.5, -1.5, 1.5, 4.5, 7.5].map(x => ({ t: 'box', x, hx: 1.5, hz: 0.55, y0: 0, y1: 1.35, ground: true })) },
  windmill:  { prims: [{ t: 'cone', r0: 4.4, r1: 2.8, h: 12 }, { t: 'cone', y0: 11.9, r0: 3.4, r1: 0.3, h: 15.9 }] },
  barn:      { prims: [{ t: 'box', hx: 6, hz: 4.5, y0: 0, y1: 5 }, ...gableBoxes(4.9, 6.5, 5, 2.8, 'x')] },
  cabin:     { prims: [{ t: 'box', hx: 4.75, hz: 3.75, y0: 0, y1: 3.8 }, ...gableBoxes(4.3, 5.2, 3.8, 2.3, 'z'),
                       { t: 'box', x: 2.6, z: 1.5, hx: 0.5, hz: 0.5, y0: 4.2, y1: 6.6 }] },          // + chimney
  lighthouse:{ prims: [{ t: 'cone', r0: 3.4, r1: 2.3, h: 20 }, { t: 'cone', y0: 20, r0: 3, r1: 3, h: 20.4 },
                       { t: 'cone', y0: 20.4, r0: 1.9, r1: 0.3, h: 24.4 }] },                    // gallery, lamp room, cap
  igloo:     { prims: [{ t: 'dome', r: 4.6, h: 3.4 }, { t: 'box', z: -4.6, hx: 1.3, hz: 1.3, y0: 0, y1: 1.3 }] },   // + entrance tunnel
  snowman:   { prims: [{ t: 'sph', y: 0.9, r: 1.1 }, { t: 'sph', y: 2.2, r: 0.8 }, { t: 'sph', y: 3.2, r: 0.55 },
                       { t: 'cone', y0: 3.65, r0: 0.38, r1: 0.38, h: 4.25 }] },
  volcano:   { prims: [{ t: 'cone', r0: 22, r1: 5, h: 16 }] },
  spire:     { prims: [{ t: 'cone', r0: 2.2, r1: 0.25, h: 8 },                                          // obsidian spike
                       { t: 'cone', x: 2.05, z: 0.6, r0: 1.1, r1: 0.6, h: 2 }, { t: 'cone', x: 2.55, z: 0.6, y0: 2, r0: 0.6, r1: 0.15, h: 3.9 }] },   // + a leaning one
  pagoda:    { prims: [{ t: 'box', hx: 4.8, hz: 4.8, y0: 0, y1: 0.8 },
                       { t: 'box', hx: 3.8, hz: 3.8, y0: 0, y1: 3.8 }, { t: 'box', hx: 4.6, hz: 4.6, y0: 3.8, y1: 5.1 },
                       { t: 'box', hx: 2.95, hz: 2.95, y0: 0, y1: 7.6 }, { t: 'box', hx: 3.5, hz: 3.5, y0: 7.6, y1: 8.9 },
                       { t: 'box', hx: 2.1, hz: 2.1, y0: 0, y1: 11.1 }, { t: 'box', hx: 2.5, hz: 2.5, y0: 11.1, y1: 12.4 },
                       { t: 'cone', r0: 0.22, r1: 0.08, h: 15.4 }] },                              // tiers with wide eaves
  torii:     { prims: [{ t: 'cone', x: -4.2, r0: 0.55, r1: 0.4, h: 7.2 }, { t: 'cone', x: 4.2, r0: 0.55, r1: 0.4, h: 7.2 },
                       { t: 'box', hx: 5.5, hz: 0.25, y0: 6.05, y1: 6.55 }, { t: 'box', hx: 6.8, hz: 0.5, y0: 6.55, y1: 7.75 }] },   // the ball can run through the gate
  lantern:   { prims: [{ t: 'cone', r0: 0.9, r1: 0.8, h: 0.35 }, { t: 'cone', r0: 0.3, r1: 0.25, h: 1.55 },
                       { t: 'cone', y0: 1.52, r0: 0.6, r1: 0.6, h: 2.33 }, { t: 'cone', y0: 2.33, r0: 0.85, r1: 0.05, h: 2.9 }] },
  // farm
  hay:       { prims: [[-1.2, 0, 0.3], [1.0, 0.4, -0.5], [0, -1.6, 1.2]].map(([x, z, ry]) => ({ t: 'box', x, z, ry, hx: 0.75, hz: 0.9, y0: 0, y1: 1.8 })) },  // bales on their sides
  cow:       { prims: [{ t: 'box', hx: 0.5, hz: 1.05, y0: 0, y1: 1.65 }, { t: 'box', z: 1.35, hx: 0.3, hz: 0.42, y0: 1.0, y1: 1.8 }] },
  scarecrow: { prims: [{ t: 'cone', r0: 0.1, r1: 0.08, h: 2.6 }, { t: 'box', hx: 1.1, hz: 0.2, y0: 1.3, y1: 2.2 }, { t: 'cone', y0: 2.2, r0: 0.6, r1: 0.1, h: 3.1 }] },
  balloon:   { prims: [{ t: 'sph', r: 4, y: 23 }, { t: 'sph', r: 4, y: 25 }, { t: 'sph', r: 1.2, y: 19.8 }, { t: 'sph', r: 0.9, y: 18.1 }] },   // floats: only high shots hit it
  // desert
  arch:      { prims: [{ t: 'cone', x: -7, r0: 3, r1: 2.2, h: 11 }, { t: 'cone', x: 7, r0: 3, r1: 2.2, h: 11 },
                       { t: 'box', hx: 9.6, hz: 2.5, y0: 10.4, y1: 13.1 }] },                       // fly or roll through the arch
  saguaro:   { prims: [{ t: 'cone', r0: 0.62, r1: 0.62, h: 7.2 },
                       { t: 'box', x: -1.0, hx: 0.9, hz: 0.38, y0: 2.22, y1: 2.98 }, { t: 'cone', x: -1.6, y0: 2.2, r0: 0.38, r1: 0.38, h: 5.4 },
                       { t: 'box', x: 1.0, hx: 0.9, hz: 0.38, y0: 3.22, y1: 3.98 }, { t: 'cone', x: 1.6, y0: 3.2, r0: 0.38, r1: 0.38, h: 6.0 }] },
  cairn:     { prims: [{ t: 'cone', r0: 1.35, r1: 0.45, h: 4.0 }] },
  // autumn
  pumpkins:  { prims: [{ t: 'dome', r: 1.0, h: 1.55 }, { t: 'dome', x: 1.7, z: 0.6, r: 0.8, h: 1.25 }, { t: 'dome', x: -1.4, z: 1.1, r: 0.7, h: 1.1 }] },
  logpile:   { prims: [{ t: 'box', hx: 2.5, hz: 1.55, y0: 0, y1: 0.68 }, { t: 'box', hx: 2.5, hz: 1.15, y0: 0, y1: 1.26 }, { t: 'box', hx: 2.5, hz: 0.75, y0: 0, y1: 1.84 }] },
  // links
  boat:      { prims: [{ t: 'box', hx: 1.45, hz: 4.0, y0: 0, y1: 1.3 }] },
  ruins:     { prims: [{ t: 'cone', x: -4, r0: 0.9, r1: 0.8, h: 7 }, { t: 'cone', x: 0, z: 1.5, r0: 0.9, r1: 0.8, h: 3.5 }, { t: 'cone', x: 4, r0: 0.9, r1: 0.8, h: 7 },
                       { t: 'box', x: 0, hx: 5.1, hz: 0.8, y0: 6.6, y1: 7.6 },
                       { t: 'box', x: 0.37, z: -2.98, ry: 0.4, hx: 1.6, hz: 0.85, y0: 0, y1: 1.65 }] },     // + the fallen column
  // winter
  crystal:   { prims: [{ t: 'cone', r0: 1.6, r1: 0.1, h: 6.5 }, { t: 'cone', x: 1.6, z: 0.5, r0: 0.9, r1: 0.1, h: 3.6 }, { t: 'cone', x: -1.1, z: 0.7, r0: 0.7, r1: 0.1, h: 2.8 }] },
  // a chairlift line along the hole: three towers, each standing on its own ground; trees are kept out
  // of the strip under the cables (`line`: its half length) and only the middle tower counts for its size
  skilift:   { line: 46, prims: [-LIFT_SPAN, 0, LIFT_SPAN].flatMap(z => [
                 { t: 'cone', z, r0: 0.45, r1: 0.35, h: 12, ground: true, far: z !== 0 },
                 { t: 'box', z, hx: 2.6, hz: 0.25, y0: 11.6, y1: 12, ground: true, far: z !== 0 }]) },
  // volcano
  geyser:    { prims: [{ t: 'dome', r: 2.4, h: 1.2 }] },
  lavarock:  { prims: [{ t: 'dome', r: 3.2, h: 2.6 }] },
  // sakura
  bamboo:    { prims: [{ t: 'cone', r0: 2.1, r1: 1.6, h: 10 }] },
  bell:      { prims: [{ t: 'box', hx: 2.3, hz: 2.3, y0: 0, y1: 0.3 },
                       ...[[-2, -2], [-2, 2], [2, -2], [2, 2]].map(([x, z]) => ({ t: 'cone', x, z, r0: 0.22, r1: 0.2, h: 4.4 })),
                       { t: 'cone', y0: 2.7, r0: 0.85, r1: 0.5, h: 4.4 },
                       { t: 'box', hx: 2.55, hz: 2.55, y0: 4.4, y1: 5.1 }, { t: 'box', hx: 1.6, hz: 1.6, y0: 5.1, y1: 5.8 }] },   // open belfry: posts, bell, roof
  // candy
  lollipop:  { prims: [{ t: 'cone', r0: 0.35, r1: 0.3, h: 8.4 }, ...discBoxes(3.2, 10.4, 0.45)] },
  candycane: { prims: [{ t: 'cone', x: -4.5, r0: 0.55, r1: 0.55, h: 6.5 }, { t: 'cone', x: 4.5, r0: 0.55, r1: 0.55, h: 6.5 },
                       ...Array.from({ length: 13 }, (_, i) => ({ t: 'sph', x: Math.cos(i / 12 * Math.PI) * 4.5, y: 6.5 + Math.sin(i / 12 * Math.PI) * 4.5, r: 0.6 })),
                       { t: 'sph', y: 11.0, z: -0.4, r: 0.9 }] },                                  // play under the hooked arch
  gumdrop:   { prims: [{ t: 'dome', r: 2.3, h: 2.8 }] },
  cupcake:   { prims: [{ t: 'cone', r0: 2.3, r1: 3.0, h: 2.6 }, { t: 'cone', y0: 2.25, r0: 3.45, r1: 1.0, h: 6.2 }, { t: 'sph', y: 6.6, r: 0.55 }] },
  // a ring of small spheres hugging the tube, a little slimmer than the drawn donut so a ball through the middle stays clear
  donut:     { prims: Array.from({ length: 24 }, (_, i) => ({ t: 'sph', x: Math.cos(i / 24 * Math.PI * 2) * 3.6, y: 5.4 + Math.sin(i / 24 * Math.PI * 2) * 3.6, r: 1.25 })) },
  gingerhouse: { prims: [{ t: 'box', hx: 5.15, hz: 4.15, y0: 0, y1: 6 }, ...gableBoxes(5.7, 4.7, 6, 2.8, 'x'),
                       { t: 'box', hx: 4.9, hz: 0.45, y0: 8.4, y1: 9.25 }, { t: 'box', x: 2.8, z: 2.0, hx: 0.65, hz: 0.65, y0: 6.5, y1: 9.3 },
                       { t: 'cone', x: -5.4, z: -4.4, r0: 0.32, r1: 0.32, h: 6.4 }, { t: 'cone', x: 5.4, z: -4.4, r0: 0.32, r1: 0.32, h: 6.4 }] },
  icecream:  { prims: [{ t: 'cone', r0: 0.3, r1: 2.3, h: 5.6 }, { t: 'cone', y0: 5.15, r0: 2.8, r1: 2.8, h: 6.05 }, { t: 'sph', y: 7.0, r: 2.6 }, { t: 'sph', y: 9.8, r: 0.5 }] },
  cake:      { prims: [{ t: 'cone', r0: 4.25, r1: 4.25, h: 2.6 }, { t: 'cone', r0: 3.15, r1: 3.15, h: 4.8 }, { t: 'cone', r0: 2.05, r1: 2.05, h: 7.0 },
                       ...Array.from({ length: 5 }, (_, i) => ({ t: 'cone', x: Math.cos(i / 5 * Math.PI * 2) * 1.3, z: Math.sin(i / 5 * Math.PI * 2) * 1.3, r0: 0.12, r1: 0.12, h: 8.2 }))] },
  cookie:    { prims: [{ t: 'box', hx: 1.2, hz: 0.8, y0: 0, y1: 0.5 }, ...discBoxes(3.6, 3.7, 0.6)] },
  jellybeans:{ prims: [{ t: 'dome', r: 2.85, h: 1.8 }] },
  chocobar:  { prims: [{ t: 'box', hx: 7, hz: 0.95, y0: 0, y1: 3.4 }, { t: 'box', x: 4.8, hx: 2.3, hz: 1.18, y0: 0, y1: 3.6 }] },
  macaron:   { prims: [{ t: 'cone', r0: 2.05, r1: 2.05, h: 4.5 }] },
  // maya
  pyramid:   { prims: [{ t: 'box', hx: 18, hz: 18, y0: 0, y1: 4.4 }, { t: 'box', hx: 15, hz: 15, y0: 0, y1: 8.8 }, { t: 'box', hx: 12, hz: 12, y0: 0, y1: 13.2 },
                       { t: 'box', hx: 9, hz: 9, y0: 0, y1: 17.6 }, { t: 'box', hx: 6, hz: 6, y0: 0, y1: 22 }, { t: 'box', hx: 3.7, hz: 3.1, y0: 0, y1: 27.5 },
                       { t: 'box', z: 0.6, hx: 2.5, hz: 0.4, y0: 27.5, y1: 30.5 }] },                     // + roof comb
  shrine:    { prims: [{ t: 'box', hx: 6, hz: 6, y0: 0, y1: 3 }, { t: 'box', hx: 4.5, hz: 4.5, y0: 0, y1: 6 }, { t: 'box', hx: 3.1, hz: 2.7, y0: 0, y1: 10.85 },
                       { t: 'box', z: 0.6, hx: 2, hz: 0.3, y0: 10.8, y1: 13.2 }] },
  stela:     { prims: [{ t: 'box', hx: 1.0, hz: 0.45, y0: 0, y1: 4.6 }, { t: 'cone', z: -1.5, r0: 0.8, r1: 0.75, h: 0.5 }] },   // + altar stone
  // play between the walls; long, so it sits on the average ground. The inner faces slope like the drawn benches.
  ballcourt: { base: 'mean', prims: [-1, 1].flatMap(sx => [{ t: 'box', x: sx * 9.6, hx: 1.2, hz: 13, y0: -3, y1: 4.7 },
                       { t: 'box', x: sx * 8.0, hx: 0.4, hz: 13, y0: -3, y1: 2.9 }, { t: 'box', x: sx * 7.4, hx: 0.2, hz: 13, y0: -3, y1: 0.75 }]) },
  serpent:   { prims: [{ t: 'box', z: 0.2, hx: 1.5, hz: 2.2, y0: 0, y1: 2.8 },
                       { t: 'box', z: 2.3, hx: 1.5, hz: 0.5, y0: 2.5, y1: 3.4 }, { t: 'box', z: 2.5, hx: 2.3, hz: 0.45, y0: 3.4, y1: 4.4 }] },   // + the fanned feather crest
  sunstone:  { prims: [{ t: 'box', hx: 3.4, hz: 1.2, y0: 0, y1: 0.9 }, ...discBoxes(3.3, 4.2, 0.5)] },
  jaguar:    { prims: [{ t: 'box', hx: 1.2, hz: 2.0, y0: 0, y1: 1.0 }, { t: 'box', z: 0.2, hx: 0.72, hz: 1.75, y0: 1.0, y1: 2.72 },
                       { t: 'sph', y: 2.55, z: -1.5, r: 0.66 }] },
  mayaarch:  { prims: [{ t: 'box', x: -4.6, hx: 1.6, hz: 1.5, y0: 0, y1: 6.2 }, { t: 'box', x: 4.6, hx: 1.6, hz: 1.5, y0: 0, y1: 6.2 },
                       ...[-1, 1].flatMap(sx => [0, 1, 2].map(k => ({ t: 'box', x: sx * (3.3 - k * 0.6), hx: 0.3, hz: 1.52, y0: 4.3 + k * 0.6, y1: 4.9 + k * 0.6 }))),
                       { t: 'box', hx: 6.4, hz: 1.65, y0: 6.2, y1: 9.9 }] },                       // corbel arch: play through it
  brazier:   { prims: [{ t: 'cone', r0: 0.7, r1: 0.5, h: 1.2 }, { t: 'cone', y0: 1.2, r0: 0.6, r1: 1.2, h: 2.2 }] },
  macaw:     { prims: [{ t: 'cone', r0: 0.25, r1: 0.18, h: 3.6 }, { t: 'box', hx: 0.8, hz: 0.1, y0: 3.32, y1: 3.48 }, { t: 'sph', x: 0.3, y: 3.85, r: 0.42 }] },
};
// bounding radius and top of each kind (for aiming and tree placement)
for (const K of Object.values(PROP_KINDS)) {
  K.R = Math.max(...K.prims.filter(q => !q.far).map(q => Math.hypot(q.x || 0, q.z || 0) + (q.t === 'box' ? Math.hypot(q.hx, q.hz) : q.r ?? Math.max(q.r0, q.r1))));
  K.H = Math.max(...K.prims.map(q => q.t === 'sph' ? q.y + q.r : q.h ?? q.y1));
  // floating things (balloons) leave room underneath: aiming only cares about the band they occupy
  K.low = Math.min(...K.prims.map(q => q.t === 'sph' ? q.y - q.r : q.y0 ?? 0));
}

function pathFrame(path, s, cum) {
  const total = cum[cum.length - 1], a = Math.max(0, Math.min(total, s));
  const [x, z] = pathAt(path, a, cum);
  const [x1, z1] = pathAt(path, Math.min(total, a + 2), cum), [x0, z0] = pathAt(path, Math.max(0, a - 2), cum);
  const L = Math.hypot(x1 - x0, z1 - z0) || 1, dx = (x1 - x0) / L, dz = (z1 - z0) / L;
  return { x, z, dx, dz, nx: dz, nz: -dx };          // n: the golfer's left
}
function resolveLayout(h) {
  const cum = pathCum(h.path);
  const at = (s, off) => { const f = pathFrame(h.path, s, cum); return [f.x + f.nx * off, f.z + f.nz * off]; };
  h.corridors = [];
  for (const r of h.routes || []) {
    const line = r.pts.map(([s, off]) => at(s, off));
    h.fairways.push({ path: line, width: r.fw });
    h.corridors.push({ path: line, w: r.fw / 2 + (r.rough ?? 12) });
  }
  h.propsW = (h.props || []).map(q => {
    const f = pathFrame(h.path, q.s, cum), [x, z] = at(q.s, q.off ?? 0);
    const K = PROP_KINDS[q.k], size = q.size ?? 1;
    return { k: q.k, x, z, size, yaw: Math.atan2(f.dx, f.dz) + (q.yaw ?? 0) * Math.PI / 180, R: K.R * size, H: K.H * size, low: K.low * size };
  });
}
for (const h of HOLES) resolveLayout(h);

/** World-space collision shapes of a hole's props (base heights from the terrain), cached. */
export function obstaclesOf(h) {
  if (h._obs) return h._obs;
  const prims = [];
  for (const q of h.propsW || []) {
    // sit on the lowest ground under the footprint (or the average, for long ones with foundations), slightly sunk in
    const mean = PROP_KINDS[q.k].base === 'mean';
    let y = heightAt(h, q.x, q.z), sum = y;
    for (let i = 0; i < 8; i++) {
      const a = i / 8 * Math.PI * 2, g = heightAt(h, q.x + Math.cos(a) * q.R * 0.7, q.z + Math.sin(a) * q.R * 0.7);
      y = Math.min(y, g); sum += g;
    }
    if (mean) y = sum / 9;
    q.y = y - 0.15;
    const c = Math.cos(q.yaw), sn = Math.sin(q.yaw), k = q.size;
    for (const P of PROP_KINDS[q.k].prims) {
      // local (x across, z along) -> world: along = (sin yaw, cos yaw), across = (cos yaw, -sin yaw)
      const lx = (P.x || 0) * k, lz = (P.z || 0) * k;
      const ox = q.x + lx * c + lz * sn, oz = q.z - lx * sn + lz * c;
      const base = P.ground ? heightAt(h, ox, oz) - 0.15 : q.y;      // a part standing on its own patch of ground
      const o = { t: P.t, x: ox, z: oz, y0: base + (P.y0 ?? 0) * k, yaw: q.yaw + (P.ry ?? 0) };
      if (P.t === 'dome') Object.assign(o, { r: P.r * k, h: P.h * k });
      else if (P.t === 'sph') Object.assign(o, { r: P.r * k, y0: base + P.y * k });
      else if (P.t === 'cone') Object.assign(o, { r0: P.r0 * k, r1: P.r1 * k, y1: base + P.h * k });
      else Object.assign(o, { hx: P.hx * k, hz: P.hz * k, y1: base + P.y1 * k });
      prims.push(o);
    }
  }
  h._obs = prims;
  return prims;
}

/** If point p is inside shape o: the outward normal and the point pushed back onto the surface. */
function hitPrim(o, p) {
  const dx = p.x - o.x, dz = p.z - o.z;
  if (o.t === 'sph') {                                         // a floating sphere (centre at y0)
    const dy = p.y - o.y0, d = Math.hypot(dx, dy, dz);
    if (d >= o.r) return null;
    const nx = dx / (d || 1), ny = d ? dy / d : 1, nz = dz / (d || 1);
    return { nx, ny, nz, x: o.x + nx * (o.r + 0.02), y: o.y0 + ny * (o.r + 0.02), z: o.z + nz * (o.r + 0.02) };
  }
  if (o.t === 'dome') {
    const dy = Math.max(0, p.y - o.y0);
    if (p.y < o.y0 - 0.3) return null;
    const f = (dx * dx + dz * dz) / (o.r * o.r) + dy * dy / (o.h * o.h);
    if (f >= 1) return null;
    let nx = dx / (o.r * o.r), ny = dy / (o.h * o.h), nz = dz / (o.r * o.r);
    const nl = Math.hypot(nx, ny, nz) || 1;
    const k = 1.002 / Math.sqrt(Math.max(f, 1e-6));
    if (f < 1e-4) return { nx: 0, ny: 1, nz: 0, x: p.x, y: o.y0 + o.h + 0.01, z: p.z };
    return { nx: nx / nl, ny: ny / nl, nz: nz / nl, x: o.x + dx * k, y: Math.max(p.y, o.y0 + dy * k), z: o.z + dz * k };
  }
  if (p.y < o.y0 - 0.3 || p.y > o.y1) return null;
  if (o.t === 'cone') {
    const t = Math.max(0, Math.min(1, (p.y - o.y0) / (o.y1 - o.y0))), rad = o.r0 + (o.r1 - o.r0) * t;
    const d = Math.hypot(dx, dz);
    if (d >= rad) return null;
    const ux = d > 1e-6 ? dx / d : 1, uz = d > 1e-6 ? dz / d : 0, sl = (o.r0 - o.r1) / (o.y1 - o.y0);
    const nl = Math.hypot(1, sl);
    return { nx: ux / nl, ny: sl / nl, nz: uz / nl, x: o.x + ux * (rad + 0.02), y: p.y, z: o.z + uz * (rad + 0.02) };
  }
  // box: push out through the nearer side
  const c = Math.cos(o.yaw), sn = Math.sin(o.yaw);
  const lx = dx * c - dz * sn, lz = dx * sn + dz * c;       // inverse of the local->world rotation above
  const px = o.hx - Math.abs(lx), pz = o.hz - Math.abs(lz);
  if (px <= 0 || pz <= 0) return null;
  let ax, az, mx = lx, mz = lz;
  if (px < pz) { ax = Math.sign(lx) || 1; az = 0; mx = ax * (o.hx + 0.02); }
  else { ax = 0; az = Math.sign(lz) || 1; mz = az * (o.hz + 0.02); }
  return { nx: ax * c + az * sn, ny: 0, nz: -ax * sn + az * c, x: o.x + mx * c + mz * sn, y: p.y, z: o.z - mx * sn + mz * c };
}

/** Bounce the ball off any prop it has run into. Returns true on a hit. */
function collideProps(ball, h, rolling) {
  const obs = obstaclesOf(h);
  if (!obs.length) return false;
  const { p, v, w } = ball;
  let hit = false;
  for (const o of obs) {
    const r = hitPrim(o, p);
    if (!r) continue;
    let { nx, ny, nz } = r;
    if (rolling) { const l = Math.hypot(nx, nz) || 1; nx /= l; nz /= l; ny = 0; }
    p.x = r.x; p.z = r.z; if (!rolling) p.y = r.y;
    const vn = v.x * nx + v.y * ny + v.z * nz;
    if (vn < 0) {
      const E = 0.38;                                     // restitution off wood / stone
      v.x -= (1 + E) * vn * nx; v.y -= (1 + E) * vn * ny; v.z -= (1 + E) * vn * nz;
      const tn = v.x * nx + v.y * ny + v.z * nz;          // scrub some of the sliding speed
      v.x = (v.x - tn * nx) * 0.75 + tn * nx; v.y = (v.y - tn * ny) * 0.75 + tn * ny; v.z = (v.z - tn * nz) * 0.75 + tn * nz;
      if (rolling) v.y = 0;
      w.x *= 0.2; w.y *= 0.2; w.z *= 0.2;
      hit = true;
    }
  }
  return hit;
}

/** Is any part of the playing area (main corridor or an extra route) at x,z? `shrink` narrows it. */
function inCorridor(h, x, z, shrink = 0) {
  if (distToPath(x, z, h.path) < roughW(h) - shrink) return true;
  for (const c of h.corridors || []) if (distToPath(x, z, c.path) < c.w - shrink) return true;
  return false;
}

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
      if (i < n && !inCorridor(h, x, z, 10)) return false;
      if (t >= land && (margin ? wetNear(x, z) : wet(x, z))) return false;
    }
    // props: blocked if the line passes one while the ball is still (or already) below its top
    const apex = Math.min(32, 0.13 * d);
    for (const q of h.propsW || []) {
      const ux = tx - pos.x, uz = tz - pos.z, L2 = ux * ux + uz * uz || 1;
      const t = Math.max(0, Math.min(1, ((q.x - pos.x) * ux + (q.z - pos.z) * uz) / L2));
      const cx = pos.x + ux * t, cz = pos.z + uz * t;
      if (Math.hypot(q.x - cx, q.z - cz) > q.R + 1.5) continue;
      const hb = 4 * apex * t * (1 - t);
      if (q.low > 0 ? (hb > q.low - 2 && hb < q.H + 2) : (t >= land || hb < q.H + 2)) return false;
    }
    return true;
  };
  const dPin = Math.hypot(h.pin[0] - pos.x, h.pin[1] - pos.z);
  if (dPin <= reach && clear(h.pin[0], h.pin[1], dPin < 170 ? 0.9 : 0.78, false)) return { x: h.pin[0], z: h.pin[1], pin: true };
  // otherwise: the point furthest along the hole, on the main line or any extra route
  const cum = pathCum(h.path), s0 = pathS(h.path, pos.x, pos.z, cum);
  let best = null, bestS = s0 + 8;
  for (const line of [h.path, ...(h.corridors || []).map(c => c.path)]) {
    const lc = pathCum(line), total = lc[lc.length - 1];
    for (let a = 0; a <= total; a += 4) {
      const [x, z] = pathAt(line, a, lc), s = pathS(h.path, x, z, cum);
      if (s <= bestS + (line === h.path ? 0 : 3)) continue;         // routes must gain a little to beat the main line
      if (Math.hypot(x - pos.x, z - pos.z) <= reach && clear(x, z, 0.72)) { best = { x, z, pin: false }; bestS = s; }
    }
  }
  return best || { x: h.pin[0], z: h.pin[1], pin: true };
}

export const COURSES = [
  { name: 'Greenfield Park', desc: 'Easy meadows to warm up on. Keep it out of the lake!', holes: [0, 1, 2, 3] },
  { name: 'Sun Mesa', desc: 'Blazing desert: tee off from a mesa and hit an island green', holes: [4, 5, 6, 7] },
  { name: 'Maple Ridge', desc: 'Red maples everywhere, creeks across the fairway and a tee up on the mountain', holes: [8, 9, 10, 11] },
  { name: 'Gale Coast', desc: 'The sea wind pushes your ball around. The cliff hole takes nerve', holes: [12, 13, 14, 15] },
  { name: 'Frost Peak', desc: 'The lakes are frozen. Land on the ice and the ball slides a long way', holes: [16, 17, 18, 19] },
  { name: 'Ember Isle', desc: 'Lava all around. Miss and it burns, and one green sits in the crater', holes: [20, 21, 22, 23] },
  { name: 'Sakura Garden', desc: 'Falling cherry blossoms, koi ponds and neatly raked sand', holes: [24, 25, 26, 27] },
  { name: 'Candy Kingdom', desc: 'All made of sweets: lollipop trees, a chocolate river, even sugar bunkers', holes: [28, 29, 30, 31] },
  { name: 'Maya Jungle', desc: 'Deep in the rainforest, past a sacred well and between the pyramids', holes: [32, 33, 34, 35] },
  { name: 'Grand Tour', desc: `Every course back to back: all ${HOLES.length} holes`, holes: HOLES.map((_, i) => i) },
  { name: 'Quick 3', desc: 'Three random holes, for a quick round', holes: null, random: 3 },
  { name: 'Random 9', desc: 'Nine surprise holes from every course', holes: null, random: 9 },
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
THEMES.candy = {
  colors: { fairway: [104, 212, 136], tee: [100, 208, 132], fringe: [118, 222, 148], green: [90, 202, 124],
            rough: [242, 140, 184], ob: [246, 168, 202], sand: [255, 244, 222], water: [104, 58, 36] },
  sky: [0x4fb2ff, 0xffc4e2], fog: 0xf2c2da, ground: 0xd8709c, hills: [0xff8cc0, 0xfcd8e8],
  trees: { n: 200, kinds: [0.3, 0.7, 0, 0], rough: 0.08 }, trunk: 0xfff4f8,
  leaves: [[0.93, 0.85, 0.62], [0.47, 0.75, 0.55], [0.13, 0.95, 0.58], [0.78, 0.7, 0.64], [0.55, 0.85, 0.6]],
  coneLeaves: [[0.93, 0.8, 0.6], [0.4, 0.75, 0.5], [0.12, 0.9, 0.56]],
  light: { sun: 0xfff2f4, sunI: 2.6, hemi: 0xffe6f2, hemiI: 1.15 }, wind: 0.8,
  liquid: { color: 0x5a301c, foam: [0.96, 0.86, 0.72], opacity: 1 }, lollies: true,       // the water is chocolate
};
THEMES.maya = {
  colors: { fairway: [96, 168, 70], tee: [92, 164, 66], fringe: [104, 180, 76], green: [102, 188, 80],
            rough: [58, 122, 48], ob: [42, 98, 40], sand: [234, 224, 196], water: [40, 160, 160] },
  sky: [0x4a94c4, 0xe4eed6], fog: 0xd0e0c6, ground: 0x3e5a2c, hills: [0x2e5a2c, 0x3c6a32],
  trees: { n: 360, kinds: [0, 0.62, 0.38, 0], rough: 0.12 }, leaves: [[0.3, 0.55, 0.22], [0.27, 0.6, 0.26], [0.33, 0.5, 0.18], [0.24, 0.55, 0.28]],
  light: { sun: 0xfff2d6, sunI: 2.3, hemi: 0xeaf4dc, hemiI: 1.3 }, wind: 0.7,
  liquid: { color: 0x14b0a6 }, pyramids: true,                                               // turquoise cenotes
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
  if (inCorridor(h, x, z) || dg < g.r + 30 ||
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
  const pts = [...h.path, h.green.c, h.tee, ...(h.corridors || []).flatMap(c => c.path)];
  for (const q of h.propsW || []) pts.push([q.x - q.R, q.z - q.R], [q.x + q.R, q.z + q.R]);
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
    if (h.fairways.some(f => distToPath(x, z, f.path) < f.width / 2 + 6)) continue;
    if ((h.propsW || []).some(q => Math.hypot(q.x - x, q.z - z) < q.R + 4)) continue;
    if ((h.propsW || []).some(q => {                       // the cleared strip under a chairlift
      const L = PROP_KINDS[q.k].line;
      if (!L) return false;
      const dx = x - q.x, dz = z - q.z, c = Math.cos(q.yaw), sn = Math.sin(q.yaw);
      return Math.abs(dx * sn + dz * c) < L * q.size && Math.abs(dx * c - dz * sn) < 7 * q.size;
    })) continue;
    if (trees.some(t => Math.hypot(t.x - x, t.z - z) < 4.5)) continue;
    const t = { x, z, y: heightAt(h, x, z), r: 1.6 + rnd() * 1.4, h: 7 + rnd() * 7, kind: 0 };
    let u = rnd(); while (t.kind < 3 && u >= kinds[t.kind]) u -= kinds[t.kind++];
    // not with its trunk at the water's edge (checked after drawing its numbers, so the other trees stay put)
    if (h.water.some(w => {
      const [lx, lz] = ellLocal(w, x, z), e = Math.hypot(lx / w.rx, lz / w.rz);
      const shore = e < 1 && w.isle ? w.isle.r - Math.hypot(x - w.isle.c[0], z - w.isle.c[1]) : (e - 1) * Math.min(w.rx, w.rz);
      return shore < t.r * 0.6 + 1.5;
    })) continue;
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
    // like a real bunker: a lip drops down near the edge, then the floor dips a little more toward the middle
    if (u < 1) y -= depth * (0.6 * (1 - smoothstep(0.72, 1, u)) + 0.55 * (1 - u * u) ** 2);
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
//  - Aerodynamic drag and Magnus lift on the ball's air-relative velocity (so wind
//    works naturally). The coefficients depend on the spin ratio S = r*omega/v and on
//    the Reynolds number: the dimples trip the boundary layer early, so a fast ball
//    slips through the air, while one slowing below ~25 m/s (a chip, the last part of
//    a high wedge) meets steeply rising drag. Fitted to TrackMan tour averages: carry
//    within ~2 %, apex within ~3 yd, landing angle within ~3 deg.
//  - Backspin makes the ball climb and land steeply; a tilted spin axis curves it
//    (straight at first, bending more as it slows, like a real slice/hook). Spin wears
//    off with the distance flown.
//  - Wind grows with height like the real surface layer (log law over grass).
//  - Midpoint (RK2) integration, so a 120 Hz step tracks the exact flight closely.
//  - Landing uses friction + backspin "check"; rolling uses grass resistance.

const RHO = 1.2;                            // air density kg/m^3 (20 °C at sea level)
export const BALL_R = 0.02135;              // m
const BALL_M = 0.04593;                     // kg
const AERO_K = 0.5 * RHO * Math.PI * BALL_R * BALL_R / BALL_M;   // accel = K * C * v^2
const RE_PER = RHO * 2 * BALL_R / 1.81e-5;  // Reynolds number per m/s of airspeed (air viscosity 1.81e-5 Pa s)
const RPM = Math.PI / 30;
const RAD = Math.PI / 180;
const SPIN_DECAY = 0.0005;                  // share of the spin lost per metre flown
const MAX_TILT = 24;                        // spin-axis tilt (deg) at curve = +-1

const cdOf = (S, Re) => 0.2228 + 0.0989 * S + 0.0832 * (1.5e5 / Math.max(Re, 6e4) - 1) + 0.1018 * (1 - smoothstep(4.5e4, 1.316e5, Re));
const clOf = (S) => 0.4146 * S / (0.1585 + S);
/** Drag and lift coefficients at spin ratio S and Reynolds number Re. */
export const aero = (S, Re) => ({ cd: cdOf(S, Re), cl: clOf(S) });

// Wind is quoted at 10 m (like a weather station) and dies away toward the grass
// (log law, roughness length 3 cm): ~0.6 of it a metre up, ~1.2 at 30 m.
const WIND_Z0 = 0.03, WIND_LN = Math.log(10 / WIND_Z0);
const windScale = (y) => y > WIND_Z0 ? Math.min(1.3, Math.log(y / WIND_Z0) / WIND_LN) : 0;

// Drag + lift + gravity for velocity (vx,vy,vz), spin w and horizontal wind (wx,wz),
// written into ACC (no allocation in the hot loop). Returns the airspeed.
const ACC = [0, 0, 0];
function airAccel(vx, vy, vz, w, wx, wz) {
  const rx = vx - wx, rz = vz - wz;
  const sp = Math.sqrt(rx * rx + vy * vy + rz * rz) || 1e-6;
  const lx = w.y * rz - w.z * vy, ly = w.z * rx - w.x * rz, lz = w.x * vy - w.y * rx;   // w x v: the lift direction
  const ln = Math.sqrt(lx * lx + ly * ly + lz * lz);          // (spin across the flight path) * airspeed
  const S = BALL_R * ln / (sp * sp);
  const D = AERO_K * cdOf(S, RE_PER * sp) * sp, L = ln > 1e-9 ? AERO_K * clOf(S) * sp * sp / ln : 0;
  ACC[0] = L * lx - D * rx; ACC[1] = L * ly - D * vy - GRAVITY; ACC[2] = L * lz - D * rz;
  return sp;
}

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
    const wx = wind ? wind.x * ws : 0, wz = wind ? wind.z * ws : 0;
    // midpoint step: the pull at the half-step velocity carries the whole step
    airAccel(v.x, v.y, v.z, w, wx, wz);
    const hdt = dt * 0.5, mx = v.x + ACC[0] * hdt, my = v.y + ACC[1] * hdt, mz = v.z + ACC[2] * hdt;
    const sp = airAccel(mx, my, mz, w, wx, wz);
    p.x += mx * dt; p.y += my * dt; p.z += mz * dt;
    v.x += ACC[0] * dt; v.y += ACC[1] * dt; v.z += ACC[2] * dt;
    const decay = Math.exp(-SPIN_DECAY * sp * dt);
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

    if (collideProps(ball, h, false)) event = event || 'prop';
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
    if (collideProps(ball, h, true)) { event = 'prop'; if (resting) { resting = false; } }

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

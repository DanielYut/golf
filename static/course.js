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

// How each surface plays. A landing (Penner's turf model, see landOnTurf): cor = rebound
// relative to a green, crater = how deep a landing dents it, mu = friction through the impact,
// soak = the share of the ball's speed a soft surface swallows as the ball ploughs in (sand).
// On the ground: skid = sliding friction while the ball still slips (backspin, a knock), a0/ac =
// rolling deceleration (a0 + ac*speed, m/s^2); a0 is also the steepest downhill pull a stopped
// ball resists (5/7*g*grade: 0.5 ~ a 7% slope). lie/spinLie = shot speed/spin from this lie.
export const SURFACES = {
  tee:     { label: 'Tee',      color: [92, 178, 74],   cor: 1.2,  crater: 0.7,  mu: 0.40, skid: 0.35, a0: 0.5, ac: 0.30, lie: 1.0,  spinLie: 1.0 },
  fairway: { label: 'Fairway',  color: [96, 182, 70],   cor: 1.2,  crater: 0.7,  mu: 0.40, skid: 0.35, a0: 0.5, ac: 0.30, lie: 1.0,  spinLie: 1.0 },
  fringe:  { label: 'Fringe',   color: [108, 194, 80],  cor: 1.1,  crater: 0.85, mu: 0.42, skid: 0.35, a0: 0.45, ac: 0.20, lie: 1.0,  spinLie: 1.0 },
  rough:   { label: 'Rough',    color: [72, 148, 52],   cor: 0.75, crater: 1.3,  mu: 0.55, skid: 0.6,  a0: 1.2, ac: 0.9,  lie: 0.85, spinLie: 0.55 },
  green:   { label: 'Green',    color: [120, 205, 90],  cor: 1.0,  crater: 1.0,  mu: 0.43, skid: 0.3,  a0: 0.55, ac: 0.12, lie: 1.0, spinLie: 1.0 },
  waste:   { label: 'Waste area', color: [214, 186, 138], cor: 0.6, crater: 1.1, mu: 0.65, skid: 0.6, a0: 2.6, ac: 1.4, lie: 0.85, spinLie: 0.6 },
  ice:     { label: 'Ice',      color: [214, 236, 246], cor: 1.5,  crater: 0.05, mu: 0.12, skid: 0.08, a0: 0.3, ac: 0.16, lie: 0.95, spinLie: 0.7 },
  lava:    { label: 'Lava',     color: [255, 92, 30],   cor: 0,    crater: 0,    mu: 1,    skid: 1,    a0: 99,  ac: 0,    lie: 0,    spinLie: 0 },
  sand:    { label: 'Bunker',   color: [228, 210, 160], cor: 0.2,  crater: 2.2,  mu: 0.9,  skid: 0.9,  a0: 6.0, ac: 2.0,  lie: 0.6,  spinLie: 0.6, soak: 0.72 },
  water:   { label: 'Water',    color: [52, 130, 200],  cor: 0,    crater: 0,    mu: 1,    skid: 1,    a0: 99,  ac: 0,    lie: 0,    spinLie: 0 },
  ob:      { label: 'Out of bounds', color: [52, 114, 42], cor: 0.75, crater: 1.3, mu: 0.55, skid: 0.6, a0: 1.2, ac: 0.9,  lie: 1.0, spinLie: 1.0 },
};

// Rain: soaked turf takes the bounce out of a landing and the pace out of a roll (greens putt slower).
const WET_SURFACES = Object.fromEntries(Object.entries(SURFACES).map(([k, s]) => [k, s.a0 >= 99 ? s
  : { ...s, cor: s.cor * 0.7, crater: s.crater * 1.3, a0: s.a0 * 1.2, ac: s.ac * 1.3 + 0.03 }]));
let turfs = SURFACES;
/** The display sets this each turn from the weather and the player's ball: wet 0 (dry) .. 1 (soaked),
 *  drag scales rolling resistance. Every copy of the physics (prediction, aim guide, viewers) follows it. */
export function setWet(wet = 0, drag = 1) {
  wet = Math.max(0, Math.min(1, +wet || 0));
  if (!wet && drag === 1) { turfs = SURFACES; return; }
  const mix = (a, b) => a + (b - a) * wet;
  turfs = Object.fromEntries(Object.entries(SURFACES).map(([k, s]) => {
    const w = WET_SURFACES[k];
    return [k, s.a0 >= 99 ? s : { ...s, cor: mix(s.cor, w.cor), crater: mix(s.crater, w.crater), a0: mix(s.a0, w.a0) * drag, ac: mix(s.ac, w.ac) * drag }];
  }));
}
const turf = (name) => turfs[name];

export const GRAVITY = 9.81;
export const FRINGE_W = 2.5;      // collar of short grass around each green
export const CUP_R = 0.24;         // gameplay cup radius (generous)
export const CUP_PULL_R = 0.42;    // a slow ball within this distance of the cup centre is drawn in…
export const CUP_PULL_A = 1.0;     // …with up to this acceleration (m/s^2; green rolling resistance is 0.55)
export const CUP_PULL_VMAX = 0.8;  // …and not at all at or above this speed (m/s)
// Settling: on slopes just steeper than the grass can hold, a ball would otherwise crawl
// downhill at walking-snail pace for ages. After crawling this long it settles to a stop.
const SETTLE = { v: 1.0, t: 1.5, vGreen: 0.35, tGreen: 3.0, cupFree: 1.5, extra: 1.6 };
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

  // ---- Practice range (its own rules: no par, no score). A row of hitting bays on a long tee line facing
  // a wide range with distance targets, and a putting green beside the bays (the hole's cup is on it).
  {
    name: 'Practice Range', par: 3, practice: true,
    tee: [0, 0], pin: [-52, -10], teeW: 26,          // teeW: the tee line is this wide (half-width, m)
    axis: [0, 1],                                    // the range runs this way (the cup is off to the side)
    path: [[0, 0], [0, 300]], roughW: 72,
    fairways: [{ path: [[0, 14], [0, 300]], width: 84 }],
    green: { c: [-52, -14], r: 18 },                 // big enough for putts up to 20 m
    bunkers: [], water: [],
    targets: [[50, -9], [100, 12], [150, -15], [200, 9], [250, -4]],   // target greens with flags: [m out, m to the left]
    nets: 70,                                        // safety nets this far either side (and across the far end)
    seed: 523,
    // a real practice green: a tilt and a ridge across the bays' side, for putts up, down, across and over it
    terrain: { amp: 0.35, rise: 0, teeLift: 0.1, greenLift: 0.25, greenSlope: [0.017, 0.009], tier: { n: [0, -1], h: 0.3 } },
  },
];
export const PRACTICE = HOLES[HOLES.length - 1];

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
  logpile:   { tilt: true, prims: [{ t: 'box', hx: 2.5, hz: 1.55, y0: 0, y1: 0.68 }, { t: 'box', hx: 2.5, hz: 1.15, y0: 0, y1: 1.26 }, { t: 'box', hx: 2.5, hz: 0.75, y0: 0, y1: 1.84 }] },
  // links
  boat:      { tilt: true, prims: [{ t: 'box', hx: 1.45, hz: 4.0, y0: 0, y1: 1.3 }] },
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
  chocobar:  { tilt: true, prims: [{ t: 'box', hx: 7, hz: 0.95, y0: 0, y1: 3.4 }, { t: 'box', x: 4.8, hx: 2.3, hz: 1.18, y0: 0, y1: 3.6 }] },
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
  sunstone:  { tilt: true, prims: [{ t: 'box', hx: 3.4, hz: 1.2, y0: 0, y1: 0.9 }, ...discBoxes(3.3, 4.2, 0.5)] },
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

// What the props are made of: how lively a ball comes off them (e) and how they grip it (mu).
// A golf ball keeps most of its bounce off stone or metal; hay, snow and cake swallow it.
const PROP_MAT = {
  stone: { e: 0.62, mu: 0.3 }, wood: { e: 0.48, mu: 0.4 }, metal: { e: 0.7, mu: 0.25 },
  soft: { e: 0.18, mu: 0.6 }, plant: { e: 0.3, mu: 0.55 }, ice: { e: 0.55, mu: 0.08 },
};
const MAT_OF = {
  windmill: 'wood', barn: 'wood', cabin: 'wood', torii: 'wood', pagoda: 'wood', logpile: 'wood', boat: 'wood', scarecrow: 'wood',
  bell: 'wood', macaw: 'wood', cookie: 'wood', gingerhouse: 'wood', chocobar: 'wood', skilift: 'metal', brazier: 'metal',
  hay: 'soft', snowman: 'soft', igloo: 'soft', balloon: 'soft', cow: 'soft', gumdrop: 'soft', cupcake: 'soft', donut: 'soft',
  icecream: 'soft', cake: 'soft', macaron: 'soft', jellybeans: 'soft', pumpkins: 'plant', saguaro: 'plant', bamboo: 'plant', crystal: 'ice',
};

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
  addScenery(h);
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
    if (PROP_KINDS[q.k].tilt) {
      // a long thing lying on the ground (a boat, a log pile) leans with the slope under it, not level and half in the hill
      const d = q.R * 0.5, s = (dx, dz) => heightAt(h, q.x + dx, q.z + dz);
      let gx = (s(d, 0) - s(-d, 0)) / (2 * d), gz = (s(0, d) - s(0, -d)) / (2 * d);
      const m = Math.hypot(gx, gz); if (m > 0.4) { gx *= 0.4 / m; gz *= 0.4 / m; }
      q.tilt = [gx, gz]; q.y = heightAt(h, q.x, q.z) - 0.1;
    }
    const c = Math.cos(q.yaw), sn = Math.sin(q.yaw), k = q.size;
    for (const P of PROP_KINDS[q.k].prims) {
      // local (x across, z along) -> world: along = (sin yaw, cos yaw), across = (cos yaw, -sin yaw)
      const lx = (P.x || 0) * k, lz = (P.z || 0) * k;
      const ox = q.x + lx * c + lz * sn, oz = q.z - lx * sn + lz * c;
      const base = P.ground ? heightAt(h, ox, oz) - 0.15 : q.y      // a part standing on its own patch of ground
        + (q.tilt ? q.tilt[0] * (ox - q.x) + q.tilt[1] * (oz - q.z) : 0);   // or on the leaning one
      const o = { t: P.t, x: ox, z: oz, y0: base + (P.y0 ?? 0) * k, yaw: q.yaw + (P.ry ?? 0) };
      if (P.t === 'dome') Object.assign(o, { r: P.r * k, h: P.h * k });
      else if (P.t === 'sph') Object.assign(o, { r: P.r * k, y0: base + P.y * k });
      else if (P.t === 'cone') Object.assign(o, { r0: P.r0 * k, r1: P.r1 * k, y1: base + P.h * k });
      else Object.assign(o, { hx: P.hx * k, hz: P.hz * k, y1: base + P.y1 * k });
      // what it's made of, and a bounding sphere for a quick "is the ball anywhere near?"
      o.m = PROP_MAT[MAT_OF[q.k] || 'stone'];
      o.bx = o.x; o.bz = o.z;
      if (o.t === 'sph') { o.by = o.y0; o.br = o.r; }
      else if (o.t === 'dome') { o.by = o.y0 + o.h / 2; o.br = Math.hypot(o.r, o.h / 2); }
      else { const hh = (o.y1 - o.y0) / 2; o.by = o.y0 + hh; o.br = Math.hypot(o.t === 'cone' ? Math.max(o.r0, o.r1) : Math.hypot(o.hx, o.hz), hh); }
      o.br += 0.35;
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

/**
 * Bounce the ball off any prop it ran into during the step from (x0,y0,z0) to where it is now.
 * The step is swept in short hops, so a fast ball can't skip through a post or a thin wall; it
 * stops at the first touch and comes off the surface by its material.
 * Returns 0 (clear), 1 (touching: resting or sliding against it) or 2 (a knock worth hearing).
 */
const NEAR = [], Q = { x: 0, y: 0, z: 0 };
function collideProps(ball, h, rolling, x0, y0, z0) {
  const obs = obstaclesOf(h);
  if (!obs.length) return 0;
  const { p, v, w } = ball;
  const dx = p.x - x0, dy = p.y - y0, dz = p.z - z0, len = Math.sqrt(dx * dx + dy * dy + dz * dz);
  const mx = x0 + dx / 2, my = y0 + dy / 2, mz = z0 + dz / 2;
  NEAR.length = 0;
  for (const o of obs) {
    const ex = o.bx - mx, ey = o.by - my, ez = o.bz - mz, rr = o.br + len / 2;
    if (ex * ex + ey * ey + ez * ez < rr * rr) NEAR.push(o);
  }
  if (!NEAR.length) return 0;
  let hit = 0;
  for (let k = 1, n = Math.max(1, Math.ceil(len / 0.2)); k <= n && !hit; k++) {
    Q.x = x0 + dx * k / n; Q.y = y0 + dy * k / n; Q.z = z0 + dz * k / n;
    for (const o of NEAR) {
      const r = hitPrim(o, Q);
      if (!r) continue;
      let { nx, ny, nz } = r;
      if (rolling) { const l = Math.hypot(nx, nz) || 1; nx /= l; nz /= l; ny = 0; }
      Q.x = p.x = r.x; Q.z = p.z = r.z; Q.y = p.y = rolling ? p.y : r.y;
      const vn = v.x * nx + v.y * ny + v.z * nz;
      if (vn < 0) {
        impact(v, w, nx, ny, nz, o.m.e * (1 - 0.25 * Math.min(1, -vn / 40)), o.m.mu);   // a hard hit squashes the ball: less lively
        if (rolling) v.y = 0;
      }
      hit = Math.max(hit, vn < -0.3 ? 2 : 1);
    }
  }
  return hit;
}

// =====================================================================  movers
// Things that move about the playing area and get in the way: sheep crossing the fairway, a boulder rolling
// over it, a gull circling the landing zone. Each keeps to a fixed track on a clock (world time T, seconds),
// so where it is at any moment is known exactly, and the ball's flight, its look-ahead, a viewer's copy and a
// replay all meet it in the same place. A ball carries its own clock: t0 at the launch, t the time since.
//   shape cyl: upright, radius r, hgt tall (from the ground, or from `lift` above it)   sph: ball of radius r
//   move  walk / roll: back and forth across the hole, slowing at each end   hop: the same, bouncing
//         fly: round and round a ring above the landing zone
//   speed: average m/s along the track   flock: how many go together
export const MOVER_KINDS = {
  sheep:      { move: 'walk', shape: 'cyl', r: 0.85, hgt: 1.5, e: 0.3, mu: 0.5, speed: 2.2, flock: 3 },
  tumbleweed: { move: 'roll', shape: 'cyl', r: 0.95, hgt: 1.8, e: 0.25, mu: 0.6, speed: 4.5, flock: 2, bounce: 0.7 },
  bale:       { move: 'roll', shape: 'cyl', r: 1.1, hgt: 2.0, e: 0.2, mu: 0.6, speed: 3.2 },
  snowball:   { move: 'roll', shape: 'cyl', r: 1.3, hgt: 2.6, e: 0.2, mu: 0.4, speed: 3.5 },
  gull:       { move: 'fly', shape: 'sph', r: 1.1, y: 4.5, bob: 2.2, e: 0.3, mu: 0.4, speed: 8, ring: 15, flock: 2 },
  penguin:    { move: 'walk', shape: 'cyl', r: 0.6, hgt: 1.3, e: 0.35, mu: 0.3, speed: 2.0, flock: 3 },
  lavaball:   { move: 'roll', shape: 'cyl', r: 1.3, hgt: 2.6, e: 0.6, mu: 0.3, speed: 3.4 },
  crane:      { move: 'fly', shape: 'sph', r: 1.2, y: 3.5, bob: 1.5, e: 0.3, mu: 0.4, speed: 6, ring: 13, flock: 2 },
  gumball:    { move: 'hop', shape: 'sph', r: 1.1, e: 0.8, mu: 0.2, speed: 3.5, bounce: 3.2, flock: 2 },
  stoneball:  { move: 'roll', shape: 'cyl', r: 1.5, hgt: 3.0, e: 0.55, mu: 0.35, speed: 3.6 },
};
const MOVER_OF = { meadow: 'sheep', desert: 'tumbleweed', autumn: 'bale', alpine: 'snowball', links: 'gull', winter: 'penguin',
  volcano: 'lavaball', sakura: 'crane', candy: 'gumball', maya: 'stoneball' };

/** The movers of a hole (none on the range), laid out once. */
export function moversOf(h) {
  if (h._movers) return h._movers;
  const out = h._movers = [], k = MOVER_OF[h.theme || 'meadow'];
  if (!k || h.practice || !h.propsW) return out;
  obstaclesOf(h);                                            // the props (and the scenery) are where they'll be
  const K = MOVER_KINDS[k], fly = K.move === 'fly', trees = makeTrees(h);
  const rnd = mulberry32((h.seed ^ 0x3c0be) >>> 0), cum = pathCum(h.path), total = cum[cum.length - 1];
  const gr = h.green, top = fly ? K.y - K.bob - K.r : Infinity;
  // a spot it can't pass: water or lava underfoot, the green or the tee, anything standing there
  const bad = (x, z) => {
    if (!fly) { const s = surfaceAt(h, x, z); if (s === 'water' || s === 'lava') return true; }
    if (Math.hypot(x - gr.c[0], z - gr.c[1]) < gr.r + 5 + K.r || Math.hypot(x - h.tee[0], z - h.tee[1]) < 30) return true;
    if (!inCorridor(h, x, z, -4)) return true;
    if (h.propsW.some(q => q.H > top - 1 && Math.hypot(q.x - x, q.z - z) < q.R + K.r + 1)) return true;
    return trees.some(t => t.y + t.h > top && Math.hypot(t.x - x, t.z - z) < t.r + K.r + 0.5);
  };
  const fr = h.par >= 5 ? [0.42, 0.62, 0.8] : h.par >= 4 ? [0.5, 0.76] : [0.52];
  const n = K.flock || 1;
  for (const f of fr) {
    let track = null;
    for (const ds of [0, 12, -12, 24, -24, 36]) {
      const F = pathFrame(h.path, f * total + ds, cum), tw = (rnd() - 0.5) * 0.7;
      const ux = F.nx * Math.cos(tw) + F.dx * Math.sin(tw), uz = F.nz * Math.cos(tw) + F.dz * Math.sin(tw);
      if (fly) {                                             // a smaller ring where there isn't room for the whole one
        for (const ring of [K.ring, K.ring * 0.7, K.ring * 0.5]) {
          const ok = Array.from({ length: 16 }, (_, i) => i / 16 * Math.PI * 2).every(a => !bad(F.x + Math.cos(a) * ring, F.z + Math.sin(a) * ring));
          if (ok) { track = { c: [F.x, F.z], ring, len: Math.PI * 2 * ring }; break; }
        }
        if (track) break;
        continue;
      }
      for (let half = roughW(h) * 0.8; half >= 10 && !track; half *= 0.8) {
        let ok = true;
        for (let i = 0; i <= 12 && ok; i++) { const s = -half + 2 * half * i / 12; ok = !bad(F.x + ux * s, F.z + uz * s); }
        if (ok) track = { a: [F.x - ux * half, F.z - uz * half], b: [F.x + ux * half, F.z + uz * half], len: 2 * half, along: [F.dx, F.dz] };
      }
      if (track) break;
    }
    if (!track) continue;
    const period = 2 * track.len / K.speed * (0.9 + rnd() * 0.2), phase = rnd() * Math.PI * 2, dir = rnd() < 0.5 ? -1 : 1;
    for (let j = 0; j < n; j++) {
      const o = (j - (n - 1) / 2);                           // a flock: side by side a little apart, a step behind each other
      const m = { k, K, ...track, period, dir, phase: phase - Math.abs(o) * 0.12 * (fly ? 1 : 2 * Math.PI * 3 / track.len), r: K.r, hgt: K.hgt, seed: rnd() };
      if (fly) { m.ring += o * 3; m.lift = o * 1.2; }
      else { const [ax, az] = track.along, sh = o * (K.r * 2 + 0.8); m.a = [track.a[0] + ax * sh, track.a[1] + az * sh]; m.b = [track.b[0] + ax * sh, track.b[1] + az * sh]; }
      out.push(m);
    }
  }
  return out;
}

/** Where mover m is at time T: o.x/y/z (the bottom of a cyl, the centre of a sph), its velocity, the ground
 *  under it (g), how far along its track it is (u, 0..1) and which way it's heading (fwd: +1 / -1). */
export function moverAt(h, m, T, o = {}) {
  const K = m.K, w = 2 * Math.PI / m.period, a = w * T + m.phase;
  if (K.move === 'fly') {
    const ang = m.dir * a, c = Math.cos(ang), s = Math.sin(ang), sp = m.ring * w * m.dir;
    o.x = m.c[0] + c * m.ring; o.z = m.c[1] + s * m.ring; o.vx = -s * sp; o.vz = c * sp;
    o.g = heightAt(h, o.x, o.z);
    o.y = o.g + K.y + (m.lift || 0) + K.bob * Math.sin(2 * a + m.seed * 6); o.vy = K.bob * 2 * w * Math.cos(2 * a + m.seed * 6);
    o.u = ang; o.fwd = 1;
    return o;
  }
  const u = 0.5 - 0.5 * Math.cos(a), du = 0.5 * Math.sin(a) * w;
  const ex = m.b[0] - m.a[0], ez = m.b[1] - m.a[1];
  o.x = m.a[0] + ex * u; o.z = m.a[1] + ez * u; o.vx = ex * du; o.vz = ez * du;
  o.g = heightAt(h, o.x, o.z); o.u = u; o.fwd = Math.sin(a) >= 0 ? 1 : -1;
  o.y = o.g; o.vy = 0;
  if (K.move === 'hop') {                                    // bounding along: up and down three times a crossing
    const b = 3 * a, s = Math.abs(Math.sin(b));
    o.y = o.g + K.r + K.bounce * s; o.vy = K.bounce * 3 * w * Math.cos(b) * Math.sign(Math.sin(b));
  } else if (K.bounce) {                                     // a tumbleweed skips as it goes
    const b = 7 * a, s = Math.abs(Math.sin(b));
    o.y = o.g + K.bounce * s; o.vy = K.bounce * 7 * w * Math.cos(b) * Math.sign(Math.sin(b));
  }
  return o;
}

/** Bounce the ball off any mover it touches during this step (in the mover's frame, then carried along with it). */
const MV = {};
function collideMovers(ball, h, rolling, x0, y0, z0) {
  if (ball.t0 == null) return 0;
  const ms = moversOf(h);
  if (!ms.length) return 0;
  const { p, v, w } = ball, T = ball.t0 + ball.t, step = Math.abs(p.x - x0) + Math.abs(p.z - z0);
  let hit = 0;
  for (const m of ms) {
    moverAt(h, m, T, MV);
    const reach = m.r + step + 0.5, ex = p.x - MV.x, ez = p.z - MV.z;
    if (ex * ex + ez * ez > reach * reach) continue;
    for (const f of [0.5, 1]) {                              // halfway and the end of the step: nothing slips through
      const qx = x0 + (p.x - x0) * f, qy = y0 + (p.y - y0) * f, qz = z0 + (p.z - z0) * f;
      const dx = qx - MV.x, dz = qz - MV.z;
      let nx, ny, nz, px, py, pz;
      if (m.K.shape === 'sph') {
        const dy = qy - MV.y, d = Math.hypot(dx, dy, dz);
        if (d >= m.r) continue;
        nx = d ? dx / d : 0; ny = d ? dy / d : 1; nz = d ? dz / d : 0;
        px = MV.x + nx * (m.r + 0.02); py = MV.y + ny * (m.r + 0.02); pz = MV.z + nz * (m.r + 0.02);
      } else {
        const d = Math.hypot(dx, dz), tp = MV.y + m.hgt;
        if (d >= m.r || qy > tp || qy < MV.y - 0.3) continue;
        if (!rolling && tp - qy < m.r - d) { nx = 0; ny = 1; nz = 0; px = qx; py = tp + 0.02; pz = qz; }
        else {
          nx = d > 1e-6 ? dx / d : 1; ny = 0; nz = d > 1e-6 ? dz / d : 0;
          px = MV.x + nx * (m.r + 0.02); py = qy; pz = MV.z + nz * (m.r + 0.02);
        }
      }
      if (rolling) { const l = Math.hypot(nx, nz) || 1; nx /= l; nz /= l; ny = 0; px = MV.x + nx * (m.r + 0.02); pz = MV.z + nz * (m.r + 0.02); py = p.y; }
      p.x = px; p.y = py; p.z = pz;
      v.x -= MV.vx; v.y -= MV.vy; v.z -= MV.vz;
      const vn = v.x * nx + v.y * ny + v.z * nz;
      if (vn < 0) impact(v, w, nx, ny, nz, m.K.e, m.K.mu);
      v.x += MV.vx; v.y += MV.vy; v.z += MV.vz;
      if (rolling) v.y = 0;
      hit = Math.max(hit, vn < -0.3 ? 2 : 1);
      break;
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
  { name: 'Ember Isle', desc: 'Lava all around, a green in the crater, and the volcano can erupt', holes: [20, 21, 22, 23] },
  { name: 'Sakura Garden', desc: 'Falling cherry blossoms, koi ponds and neatly raked sand', holes: [24, 25, 26, 27] },
  { name: 'Candy Kingdom', desc: 'All made of sweets: lollipop trees, a chocolate river, even sugar bunkers', holes: [28, 29, 30, 31] },
  { name: 'Maya Jungle', desc: 'Deep in the rainforest, past a sacred well and between the pyramids', holes: [32, 33, 34, 35] },
  { name: 'Grand Tour', desc: `Every course back to back: all ${HOLES.length - 1} holes`, holes: HOLES.map((_, i) => i).filter(i => !HOLES[i].practice) },
  { name: 'Quick 3', desc: 'Three random holes, for a quick round', holes: null, random: 3 },
  { name: 'Random 9', desc: 'Nine surprise holes from every course', holes: null, random: 9 },
  { name: 'Practice Range', desc: 'Practise hitting and putting', holes: [HOLES.indexOf(PRACTICE)], practice: true },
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
  if (Math.abs(x - h.tee[0]) < (h.teeW ?? 5) && Math.abs(z - h.tee[1]) < (h.teeW ? 4 : 7)) return 'tee';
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
  for (const q of h.propsW || []) if (!q.scenery) pts.push([q.x - q.R, q.z - q.R], [q.x + q.R, q.z + q.R]);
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
    if (h.nets && d < h.nets + 4) continue;            // nothing grows inside the range's nets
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
  if (club.putter) return { v, w: { x: dz * sp / BALL_R, y: 0, z: -dx * sp / BALL_R }, state: 'roll' };   // rolling from the start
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
const HOP_V = 1.0;                          // a rebound slower than this (m/s) - a hop under 5 cm - doesn't leave the turf
const SKID_V = 0.05;                        // slip (m/s) below which a ball on the ground counts as rolling

function sink(ball, h) {
  ball.state = 'holed';
  ball.p.x = h.pin[0]; ball.p.z = h.pin[1];
  ball.p.y = heightAt(h, h.pin[0], h.pin[1]) - CUP_DEPTH;
  ball.v.x = ball.v.y = ball.v.z = 0;
  return 'holed';
}

/**
 * The ball (velocity v, spin w) strikes a surface with unit normal n, rebound e and friction mu.
 * A rigid-sphere impulse: the normal speed comes back e times; friction works against the slip of
 * the contact point (spin included) until it either stops the slip - the ball leaves rolling - or
 * reaches mu times the normal impulse with the ball still skidding. A solid sphere (I = 2/5 m R^2)
 * stops slipping once 2/7 of the slip is taken off its speed. v and w are changed in place.
 */
function impact(v, w, nx, ny, nz, e, mu) {
  const vn = v.x * nx + v.y * ny + v.z * nz;
  if (vn >= 0) return;
  const cx = w.y * nz - w.z * ny, cy = w.z * nx - w.x * nz, cz = w.x * ny - w.y * nx;      // w x n
  let ux = v.x - BALL_R * cx, uy = v.y - BALL_R * cy, uz = v.z - BALL_R * cz;             // contact point velocity
  const un = ux * nx + uy * ny + uz * nz;
  ux -= un * nx; uy -= un * ny; uz -= un * nz;
  const us = Math.sqrt(ux * ux + uy * uy + uz * uz), jn = -(1 + e) * vn;
  const k = us > 1e-9 ? Math.min(mu * jn, us * 2 / 7) / us : 0;
  const dx = -ux * k, dy = -uy * k, dz = -uz * k;                                         // friction's share
  v.x += dx + jn * nx; v.y += dy + jn * ny; v.z += dz + jn * nz;
  const s = -2.5 / BALL_R;                                                                  // and its torque: dw = -5/(2R) n x dv
  w.x += s * (ny * dz - nz * dy); w.y += s * (nz * dx - nx * dz); w.z += s * (nx * dy - ny * dx);
}

/**
 * Landing on turf, after Penner ("The run of a golf ball", 2002): the ball dents the turf, so it
 * meets a little wall tilted back toward it - the faster and steeper the landing, the deeper - and
 * the rebound falls off with impact speed. Friction through the impact lets backspin check the
 * ball, stop it dead or even pull it back, while a ball with little spin releases and runs.
 */
const CRATER = 15.4 * RAD;                  // crater tilt for an 18.6 m/s landing at 44.4° on a green
const turfE = (v) => v < 20 ? 0.51 - 0.0375 * v + 0.000903 * v * v : 0.12;
function landOnTurf(ball, s, nx, ny, nz) {
  const { v, w } = ball;
  const vn = v.x * nx + v.y * ny + v.z * nz;
  const tx = v.x - vn * nx, ty = v.y - vn * ny, tz = v.z - vn * nz, vt = Math.sqrt(tx * tx + ty * ty + tz * tz);
  let ex = nx, ey = ny, ez = nz;
  if (vt > 1e-6 && s.crater > 0) {
    const c = Math.min(0.6, s.crater * CRATER * (Math.hypot(vt, vn) / 18.6) * (Math.atan2(-vn, vt) / (44.4 * RAD)));
    const cc = Math.cos(c), sc = Math.sin(c) / vt;
    ex = nx * cc - tx * sc; ey = ny * cc - ty * sc; ez = nz * cc - tz * sc;
  }
  impact(v, w, ex, ey, ez, Math.min(0.85, s.cor * turfE(-(v.x * ex + v.y * ey + v.z * ez))), s.mu);
  if (s.soak) {                              // ploughing through sand: it doesn't skip up the dent and out
    const k = 1 - s.soak;
    v.x *= k; v.y *= k; v.z *= k; w.x *= k; w.y *= k; w.z *= k;
  }
}

// ---- trees, shaped like the drawn ones ------------------------------------------------------
// A solid trunk (a cactus is all trunk, arms too) under a canopy of leaves and twigs: a pine's
// cone, a broadleaf's round crown, a palm's umbrella of fronds. Leaves drag on a ball passing
// through, and now and then it meets a branch - a surface at some random angle - and comes off
// it. The chance comes from a hash of where the ball is, so every replay meets the same branch.
const WOOD = { e: 0.45, mu: 0.4 }, CACTUS = { e: 0.3, mu: 0.6 };
const CANOPY = [{ lam: 0.45, drag: 0.1 }, { lam: 0.35, drag: 0.08 }, { lam: 0.22, drag: 0.05 }];   // per metre: pine, broadleaf, palm
const TREE_CELL = 8, NOTREES = [];
const cellKey = (ix, iz) => (ix + 32768) * 65536 + iz + 32768;
function treeShapes(trees) {
  if (trees._shapes) return trees._shapes;
  const shapes = trees.map((t, i) => {
    const S = { i, kind: t.kind, x: t.x, z: t.z, y0: t.y - 0.2, top: 0, tr: 0.27, tx: 0, tz: 0, R: 0, lam: 0 };
    if (t.kind === 3) {                       // cactus: a column with one or two arms
      const r = t.r * 0.7;
      S.tr = r; S.top = t.y + t.h; S.R = r * 3.2; S.arms = [];
      for (const side of i % 2 ? [-1, 1] : [1]) {
        const a = (i * 1.7) % Math.PI, cy = t.y + t.h * (0.45 + (i % 3) * 0.08);
        S.arms.push({ x: t.x + Math.cos(a) * side * r * 2.2, z: t.z + Math.sin(a) * side * r * 2.2,
          y0: cy - t.h * 0.18 - r * 0.7, y1: cy + t.h * 0.18 + r * 0.7, r: r * 0.7 });
      }
      return S;
    }
    const trunkH = t.kind === 2 ? t.h * 0.86 : t.kind === 1 ? t.h * 0.45 : t.h * 0.3;
    if (t.kind === 2) {                       // palm: a slim trunk leaning 0.12 rad about (cos i, 0, sin i)
      const lean = Math.sin(0.12) * trunkH;
      S.tx = -Math.sin(i) * lean; S.tz = Math.cos(i) * lean; S.top = t.y + Math.cos(0.12) * trunkH; S.tr = 0.16;
      Object.assign(S, { cx: t.x + S.tx, cz: t.z + S.tz, cy: S.top + 0.3, a: t.r * 1.45, b: 0.9 });
    } else if (t.kind === 1) {                // broadleaf: a round crown
      S.top = t.y + trunkH;
      Object.assign(S, { cx: t.x, cz: t.z, cy: t.y + 0.67 * t.h, a: t.r * 1.1, b: 0.28 * t.h });
    } else {                                  // pine: a cone of branches from 18 % of the height to the tip
      S.top = t.y + trunkH; S.tr = 0.25;
      Object.assign(S, { cx: t.x, cz: t.z, cb: t.y + 0.18 * t.h, ct: t.y + t.h, a: t.r * 1.15 });
    }
    S.lam = CANOPY[t.kind].lam; S.drag = CANOPY[t.kind].drag;
    S.R = Math.hypot(S.tx, S.tz) + S.a;
    return S;
  });
  const grid = new Map();                     // 8 m cells, each listing the trees that reach into it
  for (const S of shapes) {
    for (let ix = Math.floor((S.x - S.R) / TREE_CELL); ix <= Math.floor((S.x + S.R) / TREE_CELL); ix++) {
      for (let iz = Math.floor((S.z - S.R) / TREE_CELL); iz <= Math.floor((S.z + S.R) / TREE_CELL); iz++) {
        const k = cellKey(ix, iz);
        if (grid.has(k)) grid.get(k).push(S); else grid.set(k, [S]);
      }
    }
  }
  shapes.grid = grid;
  return (trees._shapes = shapes);
}

/** A repeatable 0..1 from a position (to the centimetre) and a salt. */
function hash01(x, y, z, k) {
  let h = Math.imul(Math.round(x * 100), 0x27d4eb2d) ^ Math.imul(Math.round(y * 100), 0x165667b1) ^
          Math.imul(Math.round(z * 100), 0x1b873593) ^ Math.imul(k + 1, 0x85ebca77);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d); h = Math.imul(h ^ (h >>> 12), 0x297a2d39);
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
}

/**
 * The ball against an upright solid cylinder (axis at x,z) between ya and yb on its way from
 * (x0,y0b,z0) to p: met where the step passes closest to the axis, pushed out and bounced off.
 * Returns 0 (clear), 1 (touching) or 2 (a knock worth hearing).
 */
function solidHit(ball, x, z, r, ya, yb, m, rolling, x0, y0b, z0) {
  const { p, v, w } = ball, rr = r + 0.03;
  const sx = p.x - x0, sz = p.z - z0, L2 = sx * sx + sz * sz;
  const t = L2 > 1e-12 ? Math.max(0, Math.min(1, ((x - x0) * sx + (z - z0) * sz) / L2)) : 1;
  const qx = x0 + sx * t, qz = z0 + sz * t, qy = y0b + (p.y - y0b) * t;
  let dx = qx - x, dz = qz - z;
  const d2 = dx * dx + dz * dz;
  if (d2 >= rr * rr || qy < ya || qy > yb) return 0;
  if (d2 > 1e-12) { const d = Math.sqrt(d2); dx /= d; dz /= d; }
  else { const l = Math.hypot(v.x, v.z) || 1; dx = -v.x / l; dz = -v.z / l; }
  p.x = x + dx * (rr + 0.01); p.z = z + dz * (rr + 0.01); if (!rolling) p.y = qy;
  const vn = v.x * dx + v.z * dz;
  if (vn >= 0) return 1;
  impact(v, w, dx, 0, dz, m.e, m.mu);
  if (rolling) v.y = 0;
  return vn < -0.3 ? 2 : 1;
}

/**
 * Trunks and canopies around the ball. Returns 'tree' (a knock off wood), 'leaves' (into a canopy),
 * 'touch' (resting or sliding against a trunk) or null.
 */
function treeStep(ball, trees, dt, rolling, x0, y0, z0) {
  const shapes = treeShapes(trees), { p, v, w } = ball;
  const near = shapes.grid.get(cellKey(Math.floor(p.x / TREE_CELL), Math.floor(p.z / TREE_CELL))) || NOTREES;
  let event = null, inside = -1, solid = 0;
  for (const S of near) {
    if (p.y < S.y0 - 0.5) continue;
    // the trunk (leaning, for a palm: its axis at the ball's height)
    const f = Math.max(0, Math.min(1, (p.y - S.y0) / (S.top - S.y0)));
    solid = Math.max(solid, solidHit(ball, S.x + S.tx * f, S.z + S.tz * f, S.tr, S.y0, S.top, S.kind === 3 ? CACTUS : WOOD, rolling, x0, y0, z0));
    if (S.arms) for (const A of S.arms) solid = Math.max(solid, solidHit(ball, A.x, A.z, A.r, A.y0, A.y1, CACTUS, rolling, x0, y0, z0));
    if (rolling || !S.lam) continue;
    const dx = p.x - S.cx, dz = p.z - S.cz;
    let inC;
    if (S.kind === 0) { const r = p.y < S.cb || p.y > S.ct ? 0 : S.a * (S.ct - p.y) / (S.ct - S.cb); inC = dx * dx + dz * dz < r * r; }
    else { const dy = (p.y - S.cy) / S.b; inC = (dx * dx + dz * dz) / (S.a * S.a) + dy * dy < 1; }
    if (!inC) continue;
    inside = S.i;
    const sp = Math.sqrt(v.x * v.x + v.y * v.y + v.z * v.z), ds = sp * dt, k = Math.exp(-S.drag * ds);
    v.x *= k; v.y *= k; v.z *= k;                                        // leaves and twigs
    if (hash01(p.x, p.y, p.z, S.i * 3) < 1 - Math.exp(-S.lam * ds)) {    // a branch, facing the ball at some angle
      const c = 2 * hash01(p.x, p.y, p.z, S.i * 3 + 1) - 1, ph = 2 * Math.PI * hash01(p.x, p.y, p.z, S.i * 3 + 2), sr = Math.sqrt(1 - c * c);
      let nx = sr * Math.cos(ph), ny = c, nz = sr * Math.sin(ph);
      if (nx * v.x + ny * v.y + nz * v.z > 0) { nx = -nx; ny = -ny; nz = -nz; }
      impact(v, w, nx, ny, nz, WOOD.e * 0.8, WOOD.mu);
      w.x *= 0.5; w.y *= 0.5; w.z *= 0.5;
      event = 'tree';
    }
    if (ball.inTree !== S.i) event = event || 'leaves';
  }
  ball.inTree = inside;
  return solid === 2 ? 'tree' : event || (solid ? 'touch' : null);
}

/**
 * Advance a ball one step. ball = {p, v, w (spin rad/s), state, landed}
 * state: 'air' | 'roll' | 'stop' | 'water' | 'holed'
 * Returns an event string on notable events ('bounce', 'tree', 'leaves', 'prop', 'land', 'lip', ...) or null.
 */
export function stepBall(ball, h, wind, dt, trees) {
  const { p, v, w } = ball;
  if (ball.t0 != null) ball.t = (ball.t || 0) + dt;       // the ball's clock: where the movers are
  const x0 = p.x, y0 = p.y, z0 = p.z;
  let event = null;
  if (ball.state === 'air') {
    const vx0 = v.x, vy0 = v.y, vz0 = v.z;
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

    let touched = false;                    // knocked off course this step: its end is no straight line
    if (trees) {
      event = treeStep(ball, trees, dt, false, x0, y0, z0);
      touched = event === 'tree' || event === 'touch';
      if (event === 'touch') event = null;
    }
    const knock = Math.max(collideProps(ball, h, false, x0, y0, z0), collideMovers(ball, h, false, x0, y0, z0));
    if (knock) { touched = true; if (knock === 2) event = 'prop'; }
    const gy = heightAt(h, p.x, p.z);
    if (p.y <= gy) {
      // where the step met the ground (unless something knocked it this step): bisect along it
      if (!touched && y0 > heightAt(h, x0, z0)) {
        let lo = 0, hi = 1;
        for (let i = 0; i < 6; i++) {
          const m = (lo + hi) / 2;
          if (y0 + (p.y - y0) * m > heightAt(h, x0 + (p.x - x0) * m, z0 + (p.z - z0) * m)) lo = m; else hi = m;
        }
        p.x = x0 + (p.x - x0) * hi; p.z = z0 + (p.z - z0) * hi;
        v.x = vx0 + (v.x - vx0) * hi; v.y = vy0 + (v.y - vy0) * hi; v.z = vz0 + (v.z - vz0) * hi;
      }
      p.y = heightAt(h, p.x, p.z);
      const { gx, gz } = slopeAt(h, p.x, p.z);
      const nl = Math.sqrt(gx * gx + 1 + gz * gz), nx = -gx / nl, ny = 1 / nl, nz = -gz / nl;   // surface normal
      const vn = v.x * nx + v.y * ny + v.z * nz;
      if (vn < 0) {
        const sname = surfaceAt(h, p.x, p.z);
        if (sname === 'water' || sname === 'lava') { ball.state = 'water'; ball.hazard = sname; return 'water'; }
        if (!ball.landed) { ball.landed = { x: p.x, z: p.z }; event = 'land'; }
        if (Math.hypot(p.x - h.pin[0], p.z - h.pin[1]) < CUP_R && -vn < 7) return sink(ball, h);  // dunk!
        landOnTurf(ball, turf(sname), nx, ny, nz);
        const out = v.x * nx + v.y * ny + v.z * nz;
        if (out > HOP_V) event = event || 'bounce';
        else { v.x -= out * nx; v.z -= out * nz; v.y = 0; ball.state = 'roll'; }   // too little to leave the turf: it runs on
      }
    }
  } else if (ball.state === 'roll') {
    const sname = surfaceAt(h, p.x, p.z);
    if (sname === 'water' || sname === 'lava') { ball.state = 'water'; ball.hazard = sname; return 'water'; }
    const s = turf(sname);
    const { gx, gz } = slopeAt(h, p.x, p.z);
    let resting = false;
    // slip of the contact point: spin the turf hasn't yet worn off (from a landing, a knock off a post)
    const ux = v.x + BALL_R * w.z, uz = v.z - BALL_R * w.x, us = Math.hypot(ux, uz);
    if (us > SKID_V) {
      // skidding: sliding friction works on the slip until the ball rolls - so backspin checks it
      // up, or with enough of it pulls the ball back - while the slope pulls with all of gravity
      const k = Math.min(s.skid * GRAVITY * dt, us / 3.5) / us, dvx = -ux * k, dvz = -uz * k;
      v.x += dvx - GRAVITY * gx * dt; v.z += dvz - GRAVITY * gz * dt;
      w.x -= 2.5 / BALL_R * dvz; w.z += 2.5 / BALL_R * dvx;
      ball.creepT = 0;
    } else {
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
      if (sp < dec * dt + 0.02) {
        // nearly stopped: stays put unless the slope beats the grass resistance
        if (slopeA <= s.a0 || settling) resting = true;
        else { const k = (slopeA - s.a0) / slopeA; v.x += sax * k * dt; v.z += saz * k * dt; }
      } else {
        v.x += (sax - dec * v.x / sp) * dt;
        v.z += (saz - dec * v.z / sp) * dt;
      }
      w.x = v.z / BALL_R; w.z = -v.x / BALL_R;                            // rolling: the spin follows the ball
    }
    w.y *= Math.exp(-4 * dt);                                             // spin about the vertical wears off on the grass
    if (!resting) { p.x += v.x * dt; p.z += v.z * dt; }
    const gy = heightAt(h, p.x, p.z);
    // over a crest the ground can fall away faster than gravity brings the ball down: it takes off
    const climb = gx * v.x + gz * v.z, yFree = y0 + climb * dt - 0.5 * GRAVITY * dt * dt;
    if (!resting && gy < yFree - 5e-5 && v.x * v.x + v.z * v.z > 4) {
      ball.state = 'air'; p.y = yFree; v.y = climb - GRAVITY * dt;
      return event;
    }
    p.y = gy;
    // against a prop or a trunk: a knock bounces it off; held there (a slope pressing it on), it stays
    const knock = Math.max(collideProps(ball, h, true, x0, y0, z0), collideMovers(ball, h, true, x0, y0, z0)), te = trees ? treeStep(ball, trees, dt, true, x0, y0, z0) : null;
    if (knock === 2 || te === 'tree') { event = knock === 2 ? 'prop' : 'tree'; resting = false; }
    else if (knock || te === 'touch') resting = Math.hypot(v.x, v.z) < 0.15 || resting;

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

// ---------------------------------------------------------------------------
// Scenery: each theme's own things scattered round the hole, well off the fairways (out of the normal line of
// play, but solid like any prop). Seeded by the hole, so it's the same every time and on every screen. Placed
// after the trees (which are left exactly where they were) and kept clear of them, the props, water and sand.
const SCENERY = {
  meadow:  { hay: 3, cow: 3, scarecrow: 1.5, wall: 1.5, rock: 1, windmill: 0.6, barn: 0.4, balloon: 0.4 },
  desert:  { saguaro: 4, cairn: 2, rock: 1.5, boulder: 1, butte: 0.4, arch: 0.3 },
  autumn:  { pumpkins: 3, logpile: 2, scarecrow: 1, hay: 1, rock: 1, cabin: 0.6 },
  alpine:  { cairn: 3, boulder: 2, rock: 2, cabin: 0.6 },
  links:   { cairn: 2, wall: 2, rock: 2, boat: 1, ruins: 0.5, lighthouse: 0.2 },
  winter:  { snowman: 3, crystal: 2.5, igloo: 1.5, boulder: 1 },
  volcano: { lavarock: 3, spire: 3, geyser: 1.5, rock: 1 },
  sakura:  { lantern: 4, bamboo: 2.5, rock: 1, torii: 0.6, bell: 0.4, pagoda: 0.3 },
  candy:   { lollipop: 3, gumdrop: 3, cupcake: 1.5, icecream: 1.5, macaron: 1.5, jellybeans: 1.5, cookie: 1, candycane: 0.6 },
  maya:    { stela: 3, brazier: 2, macaw: 2, jaguar: 1, serpent: 1, sunstone: 0.8, shrine: 0.3 },
};
const SCENERY_N = 26;
function addScenery(h) {
  if (h._scenery) return;
  h._scenery = true;
  const kinds = SCENERY[h.theme || 'meadow'];
  if (!kinds || h.practice || !h.propsW) return;        // not the range, nor the flat test hole the club distances come from
  const trees = makeTrees(h);                               // the trees first, as they always were
  const rnd = mulberry32((h.seed ^ 0x5ce4e) >>> 0), b = holeBounds(h, 42), tot = Object.values(kinds).reduce((a, w) => a + w, 0);
  const list = h.propsW;
  let near = null;                                          // a little group of the same thing: a herd, a row of lanterns
  for (let i = 0, n = 0; i < 1800 && n < SCENERY_N; i++) {
    let x = b.minX + rnd() * (b.maxX - b.minX), z = b.minZ + rnd() * (b.maxZ - b.minZ);
    let u = rnd() * tot, k = null;
    for (const [kk, w] of Object.entries(kinds)) { if ((u -= w) <= 0) { k = kk; break; } }
    k ||= Object.keys(kinds)[0];
    if (near) { k = near.k; const a = rnd() * Math.PI * 2, r = near.R * 2 + 3 + rnd() * 4; x = near.x + Math.cos(a) * r; z = near.z + Math.sin(a) * r; near.left--; }
    const K = PROP_KINDS[k], small = K.H < 5;                // small things are made bigger, or they'd be lost among the trees
    const size = small ? 1.5 + rnd() * 0.5 : 1 + rnd() * 0.3, yaw = rnd() * Math.PI * 2, R = K.R * size;
    if (near && near.left <= 0) near = null;
    const s = surfaceAt(h, x, z);
    if (s !== 'ob' && s !== 'rough' && s !== 'waste') continue;
    if (distToPath(x, z, h.path) < 26 + R) continue;
    if (h.fairways.some(f => distToPath(x, z, f.path) < f.width / 2 + 16 + R)) continue;
    if (Math.hypot(x - h.green.c[0], z - h.green.c[1]) < h.green.r + 18 + R || Math.hypot(x - h.tee[0], z - h.tee[1]) < 22 + R) continue;
    if (h.water.some(w => { const [lx, lz] = ellLocal(w, x, z); return Math.hypot(lx / (w.rx + R + 3), lz / (w.rz + R + 3)) < 1; })) continue;
    if (h.bunkers.some(q => Math.hypot(q[0] - x, q[1] - z) < q[2] + R + 2)) continue;
    if (list.some(q => Math.hypot(q.x - x, q.z - z) < q.R + R + 3)) continue;
    if (trees.some(t => Math.hypot(t.x - x, t.z - z) < t.r + R + 0.5)) continue;
    list.push({ k, x, z, size, yaw, R, H: K.H * size, low: K.low * size, scenery: true });
    n++;
    if (!near && small && K.R * size < 6) near = { k, x, z, R, left: 1 + Math.floor(rnd() * 2) };
  }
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

import type { Matrix } from './containers.js';

// 0.4.0.2 scene transforms and measured mesh sections in millimetres.
// A solid is [centre X, bottom Y, centre Z, width, height, depth] in the
// furniture frame, independent of the jewellery box's rotation and pivot.
type Solid = [number, number, number, number, number, number];

const desk: Solid[] = [
  [0, 935, 0, 1200, 65, 1950],
  [0, 0, -623, 885, 935, 114],
  [0, 0, 623, 885, 935, 114],
];
function cabinet(width: number, top: number, thickness: number, depth: number): Solid[] {
  const side = width / 2 - 35;
  return [
    [0, top - thickness, 0, width, thickness, depth],
    [-side, 0, 0, 70, top - thickness, depth],
    [side, 0, 0, 70, top - thickness, depth],
  ];
}
const longCabinet = cabinet(3950, 1325, 50, 640);
const shortCabinet = cabinet(1950, 1325, 50, 640);
function wall(top: number): Solid[] {
  return [
    [0, 0, 190, 4000, 250, 380],
    [0, 250, 30, 4000, top - 290, 60],
    [0, top - 40, 205, 4000, 40, 350],
  ];
}
const lower = wall(750);
const middle = wall(1250);
const upper = wall(1750);
const books: Solid[] = [...upper, [1415, 1750, 198, 345, 98, 245]];
// Keyed by the visible container. The support is scenery and has no pick ID.
export const carriers: ReadonlyMap<number, [Matrix, Solid[]]> = new Map<number, [Matrix, Solid[]]>([
  [337590, [[1000, 0, 0, 171500, 0, 1000, 0, 0, 0, 0, -1000, 242500], middle]], // PanelWallShelvesFourSectionsCupboard, transform 293320
  [340957, [[951, 0, -309, 149354, 0, 1000, 0, 0, -309, 0, -951, 242206], middle]], // PanelWallShelvesFourSections, transform 314838
  [340965, [[1000, 0, 0, 157500, 0, 1000, 0, 0, 0, 0, -1000, 242500], lower]], // PanelWallShelvesFourSections, transform 337829
  [460566, [[-1000, 0, 0, 283133, 0, 1000, 0, 0, 0, 0, 1000, 104200], middle]], // PanelWallShelvesFourSections, transform 457995
  [476165, [[-383, 0, 924, 62448, 0, 1000, 0, 0, 924, 0, 383, 109199], lower]], // PanelWallShelvesFourSections, transform 435026
  [360164, [[1000, 0, 0, 206633, 0, 1000, 0, 0, 0, 0, -1000, 347283], middle]], // PanelWallShelvesFourSections, transform 509561
  [448274, [[0, 0, -1000, 220633, 0, 1000, 0, 0, -1000, 0, 0, 329283], middle]], // PanelWallShelvesFourSections, transform 343566
  [562300, [[-1000, 0, 0, 202633, 0, 1000, 0, 0, 0, 0, 1000, 303283], middle]], // PanelWallShelvesFourSections, transform 509466
  [340961, [[-1000, 0, -2, 170426, 0, 1000, 0, 0, -2, 0, 1000, 164924], desk]], // Table_Personal_029ATL, transform 182968
  [340960, [[-1000, 0, 18, 58479, 0, 1000, 0, 0, 18, 0, 1000, 248401], desk]], // Table_Personal_029ATL, transform 181367
  [340966, [[1000, 0, 0, 48460, 0, 1000, 0, 0, 0, 0, -1000, 216720], desk]], // Table_Personal_029ATL, transform 181667
  [340962, [[25, 0, -1000, 184648, 0, 1000, 0, 29, -1000, 0, -25, 204049], cabinet(1950, 1000, 40, 830)]], // Cupboard_Small_022ATL, transform 204208
  [340955, [[145, -2, 989, 66409, -2, 1000, 2, 0, 989, 2, -145, 225127], cabinet(1850, 1500, 40, 612)]], // Cupboard_Shelf_022ATL, transform 197605
  [329068, [[-1000, 0, 0, 253500, 0, 1000, 0, -13000, 0, 0, 1000, 188500], lower]], // PanelWallShelvesFourSections, transform 293696
  [340959, [[0, 0, -1000, 152540, 0, 1000, 0, 0, -1000, 0, 0, 142460], longCabinet]], // CupboardTechnicalBaseLong, transform 327677
  [340956, [[55, 0, 998, 162800, 0, 1000, 0, 0, 998, 0, -55, 207730], longCabinet]], // CupboardTechnicalBaseLong, transform 327689
  [340964, [[999, 0, -50, 84140, 0, 1000, 0, 0, -50, 0, -999, 165528], longCabinet]], // CupboardTechnicalBaseLong, transform 327685
  [453831, [[73, 0, 997, 43017, 0, 1000, 0, 0, 997, 0, -73, 79016], desk]], // Table_Personal_029ATL, transform 241448
  [453833, [[-972, 0, 234, 168800, 0, 1000, 0, 0, 234, 0, 972, 38389], desk]], // Table_Personal_029ATL, transform 241925
  [453834, [[-966, 0, 259, 93425, 0, 1000, 0, 0, 259, 0, 966, 97724], shortCabinet]], // CupboardTechnicalBase, transform 288107
  [453838, [[-957, 0, -291, 76004, 0, 1000, 0, 0, -291, 0, 957, 103600], shortCabinet]], // CupboardTechnicalBase, transform 288102
  [453830, [[-272, 0, -962, 25879, 0, 1000, 0, 0, -962, 0, 272, 186861], shortCabinet]], // CupboardTechnicalBase, transform 288101
  [453835, [[-259, 0, -966, 164095, 0, 1000, 0, 0, -966, 0, 259, 40916], longCabinet]], // CupboardTechnicalBaseLong, transform 436033
  [453836, [[23, 0, -1000, 113153, 0, 1000, 0, 0, -1000, 0, -23, 232250], longCabinet]], // CupboardTechnicalBaseLong, transform 436023
  [453832, [[-380, -5, 925, 91678, -14, 1000, 0, 30, 925, 13, 380, 42905], longCabinet]], // CupboardTechnicalBaseLong, transform 436049
  [476162, [[942, 0, 335, 122380, 0, 1000, 0, 0, 335, 0, -942, 154719], desk]], // Table_Personal_029ATL, transform 253240
  [476163, [[918, 0, -398, 121033, 0, 1000, 0, 0, -398, 0, -918, 120415], desk]], // Table_Personal_029ATL, transform 252661
  [440639, [[-383, 0, -924, 106239, 0, 1000, 0, 0, -924, 0, 383, 130387], desk]], // Table_Personal_029ATL, transform 252580
  [476164, [[32, 0, 1000, 288858, 0, 1000, 0, 0, 1000, 0, -32, 114874], desk]], // Table_Personal_029ATL, transform 252745
  [476161, [[-1000, 0, 0, 286933, 0, 1000, 0, 0, 0, 0, 1000, 114906], cabinet(1850, 1325, 40, 612)]], // Cupboard_Shelf_022ATL, transform 281570
  [360165, [[21, -1000, 0, 124060, 0, 0, 1000, 309, 1000, 21, 0, 214087], [[0, 0, 0, 1600, 440, 540]]]], // Box01_060ATL, transform 299178
  [562299, [[-1000, 0, 0, 194633, 0, 1000, 0, 0, 0, 0, 1000, 347283], upper]], // PanelWallShelvesFourSections, transform 509491
  [562302, [[0, 0, -1000, 236633, 0, 1000, 0, 0, -1000, 0, 0, 309283], upper]], // PanelWallShelvesFourSections, transform 509534
  [562301, [[1000, 0, 0, 198633, 0, 1000, 0, 0, 0, 0, -1000, 323283], books]], // PanelWallShelvesFourSections, transform 509536
  [438296, [[0, 0, 1000, 228633, 0, 1000, 0, 0, 1000, 0, 0, 329283], upper]], // PanelWallShelvesFourSections, transform 509566
  [572001, [[0, 0, 1000, 42613, 0, 1000, 0, 0, 1000, 0, 0, 319343], cabinet(1950, 1085, 58, 1000)]], // Cupboard_Canteen_034to035ATL, transform 573572
]);

// These lower shelves share a front panel with the wall section. At 1.10 m
// the mesh has an open bay between the posts (local X ±1.70 m). Keep the
// posts and the back upright. Only the four front corners meet the shelf.
export function openShelves(diagram: Float32Array, start: number, end: number, frames: ReadonlyMap<number, unknown>) {
  for (const id of [340965, 476165]) {
    const support = carriers.get(id);
    if (!support || !frames.has(id)) continue;
    const [m] = support;
    for (let i = start; i < end; i += 6) {
      const x = diagram[i],
        z = diagram[i + 1];
      if (x === undefined || z === undefined) throw RangeError('Missing wall vertex');
      const u = x - m[3] / 1000,
        v = z - m[11] / 1000;
      const depth = u * m[2] + v * m[10];
      // Halfway between the back (60 mm) and the inner lip (120 mm).
      if (depth > 90 && depth < 380 && Math.abs(u * m[0] + v * m[8]) < 1700) diagram[i + 2] = 0.75;
    }
  }
}

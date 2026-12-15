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
const upper = wall(1750);
const books: Solid[] = [...upper, [1415, 1750, 198, 345, 98, 245]];
// Keyed by the visible container. The support is scenery and has no pick ID.
export const carriers: ReadonlyMap<number, [Matrix, Solid[]]> = new Map<number, [Matrix, Solid[]]>([
  [340961, [[-1000, 0, -2, 170426, 0, 1000, 0, 0, -2, 0, 1000, 164924], desk]], // Table_Personal_029ATL, transform 182968
  [340960, [[-1000, 0, 18, 58479, 0, 1000, 0, 0, 18, 0, 1000, 248401], desk]], // Table_Personal_029ATL, transform 181367
  [340966, [[1000, 0, 0, 48460, 0, 1000, 0, 0, 0, 0, -1000, 216720], desk]], // Table_Personal_029ATL, transform 181667
  [340962, [[25, 0, -1000, 184648, 0, 1000, 0, 29, -1000, 0, -25, 204049], cabinet(1950, 1000, 40, 830)]], // Cupboard_Small_022ATL, transform 204208
  [340955, [[145, -2, 989, 66409, -2, 1000, 2, 0, 989, 2, -145, 225127], cabinet(1850, 1500, 40, 612)]], // Cupboard_Shelf_022ATL, transform 197605
  [329068, [[-1000, 0, 0, 253500, 0, 1000, 0, -13000, 0, 0, 1000, 188500], wall(750)]], // PanelWallShelvesFourSections, transform 293696
  [340959, [[0, 0, -1000, 152540, 0, 1000, 0, 0, -1000, 0, 0, 142460], longCabinet]], // CupboardTechnicalBaseLong, transform 327677
  [340956, [[55, 0, 998, 162800, 0, 1000, 0, 0, 998, 0, -55, 207730], longCabinet]], // CupboardTechnicalBaseLong, transform 327689
  [340964, [[999, 0, -50, 84140, 0, 1000, 0, 0, -50, 0, -999, 165528], longCabinet]], // CupboardTechnicalBaseLong, transform 327685
  [453815, [[73, 0, 997, 43017, 0, 1000, 0, 0, 997, 0, -73, 79016], desk]], // Table_Personal_029ATL, transform 241448
  [453817, [[-972, 0, 234, 168800, 0, 1000, 0, 0, 234, 0, 972, 38389], desk]], // Table_Personal_029ATL, transform 241909
  [453818, [[-966, 0, 259, 93425, 0, 1000, 0, 0, 259, 0, 966, 97724], shortCabinet]], // CupboardTechnicalBase, transform 288107
  [453822, [[-957, 0, -291, 76004, 0, 1000, 0, 0, -291, 0, 957, 103600], shortCabinet]], // CupboardTechnicalBase, transform 288102
  [453814, [[-272, 0, -962, 25879, 0, 1000, 0, 0, -962, 0, 272, 186861], shortCabinet]], // CupboardTechnicalBase, transform 288101
  [453819, [[-259, 0, -966, 164095, 0, 1000, 0, 0, -966, 0, 259, 40916], longCabinet]], // CupboardTechnicalBaseLong, transform 436033
  [453820, [[23, 0, -1000, 113153, 0, 1000, 0, 0, -1000, 0, -23, 232250], longCabinet]], // CupboardTechnicalBaseLong, transform 436023
  [453816, [[-380, -5, 925, 91678, -14, 1000, 0, 30, 925, 13, 380, 42905], longCabinet]], // CupboardTechnicalBaseLong, transform 436049
  [476148, [[942, 0, 335, 122380, 0, 1000, 0, 0, 335, 0, -942, 154719], desk]], // Table_Personal_029ATL, transform 253240
  [476149, [[918, 0, -398, 121033, 0, 1000, 0, 0, -398, 0, -918, 120415], desk]], // Table_Personal_029ATL, transform 252661
  [440625, [[-383, 0, -924, 106239, 0, 1000, 0, 0, -924, 0, 383, 130387], desk]], // Table_Personal_029ATL, transform 252580
  [476150, [[32, 0, 1000, 288858, 0, 1000, 0, 0, 1000, 0, -32, 114874], desk]], // Table_Personal_029ATL, transform 252745
  [476147, [[-1000, 0, 0, 286933, 0, 1000, 0, 0, 0, 0, 1000, 114906], cabinet(1850, 1325, 40, 612)]], // Cupboard_Shelf_022ATL, transform 281570
  [360447, [[21, -1000, 0, 124060, 0, 0, 1000, 309, 1000, 21, 0, 214087], [[0, 0, 0, 1600, 440, 540]]]], // Box01_060ATL, transform 299178
  [562782, [[-1000, 0, 0, 194633, 0, 1000, 0, 0, 0, 0, 1000, 347283], upper]], // PanelWallShelvesFourSections, transform 509491
  [562785, [[0, 0, -1000, 236633, 0, 1000, 0, 0, -1000, 0, 0, 309283], upper]], // PanelWallShelvesFourSections, transform 509534
  [562784, [[1000, 0, 0, 198633, 0, 1000, 0, 0, 0, 0, -1000, 323283], books]], // PanelWallShelvesFourSections, transform 509536
  [438664, [[0, 0, 1000, 228633, 0, 1000, 0, 0, 1000, 0, 0, 329283], upper]], // PanelWallShelvesFourSections, transform 509566
  [572494, [[0, 0, 1000, 42613, 0, 1000, 0, 0, 1000, 0, 0, 319343], cabinet(1950, 1085, 58, 1000)]], // Cupboard_Canteen_034to035ATL, transform 573572
]);

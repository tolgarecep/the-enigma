/**
 * The test room, as data. World coordinates in tiles: +x runs to the lower right of the
 * screen, +y runs to the lower left. (0,0) is the far (top) corner.
 */

export type PropKind =
  | 'car' | 'bus' | 'rubble' | 'barrier' | 'column' | 'stump' | 'dumpster'
  | 'shelf' | 'counter' | 'barrels' | 'lamp' | 'slab' | 'tree' | 'tower' | 'shelter';

export interface WallDef {
  /** Start of the wall, on its centre line. */
  x: number;
  y: number;
  dir: 'x' | 'y';
  /**
   * One character per tile:
   *   # tall wall   T extra tall wall   w window (sill and lintel)
   *   - broken low wall   . opening
   */
  plan: string;
  skin?: 'plaster' | 'brick' | 'shop';
}

export interface PropDef {
  kind: PropKind;
  /** Centre of the footprint. */
  x: number;
  y: number;
  /** Long side runs along y instead of x. */
  turn?: boolean;
  /** Paint or variation. */
  v?: number;
}

/** A stop on a patrol. Angles are world degrees: 0 = +x, 90 = +y. */
export interface PatrolPoint {
  x: number;
  y: number;
  /** Directions to look in turn while paused here, with the seconds spent on each. */
  look?: { angle: number; hold: number }[];
}

export interface PatrolDef {
  outfit: 0 | 1 | 2 | 3;
  /** Posted on top of the tower at his (single) route point. */
  scout?: boolean;
  route: PatrolPoint[];
  /** If set, he turns into a ghost at nightfall and drifts round this route, walls or not. */
  ghostRoute?: PatrolPoint[];
}

export interface FloorDef {
  x0: number; y0: number; x1: number; y1: number;
  mat: 'pavement' | 'concrete' | 'tile';
}

/** A mound of sand: centre, half widths, and height at the top. */
export interface DuneDef { x: number; y: number; rx: number; ry: number; h: number }

/**
 * The long way home: a strip of ground running on from the block toward +y.
 */
export interface RoadDef {
  /** Its sides, and where it ends. */
  x0: number; x1: number; y1: number;
  dunes: DuneDef[];
  /** Rain starts at the first y and is at its heaviest from the second. */
  rain: { from: number; full: number };
  /** Carrying the crate past this y brings up the title. */
  titleAt: number;
}

export interface LevelDef {
  /** A room under a roof, seen with its near walls taken away. */
  indoor?: boolean;
  width: number;
  height: number;
  start: { x: number; y: number; facing: number };
  /** Where the crate has to go. */
  exit: { x0: number; y0: number; x1: number; y1: number };
  road: RoadDef;
  floors: FloorDef[];
  walls: WallDef[];
  props: PropDef[];
  signs: { x: number; y: number; z: number; text: string }[];
  patrols: PatrolDef[];
  items: { type: 'crate'; x: number; y: number }[];
}

/** Where he lives between deliveries. The sun is coming up outside. */
export const SAFEHOUSE: LevelDef = {
  indoor: true,
  width: 9,
  height: 7,
  start: { x: 5.5, y: 0.2, facing: 90 },
  exit: { x0: 0, y0: 0, x1: 0, y1: 0 },
  road: { x0: 0, x1: 0, y1: 0, dunes: [], rain: { from: 99, full: 100 }, titleAt: 99 },
  floors: [],
  walls: [
    { x: 0, y: 0, dir: 'x', plan: '#####.###' },
    { x: 0, y: 0, dir: 'y', plan: '##ww#w#' },
  ],
  props: [],
  signs: [],
  patrols: [],
  items: [],
};

export const LEVEL: LevelDef = {
  width: 38,
  height: 30,
  start: { x: 3, y: 26, facing: -45 },
  exit: { x0: 4.0, y0: 125.0, x1: 7.6, y1: 128.6 },

  road: {
    x0: 0, x1: 11, y1: 132,
    rain: { from: 33, full: 48 },
    titleAt: 47,
    dunes: [
      // One on each side first, so there is a way round.
      { x: 2.8, y: 72, rx: 4.6, ry: 5.2, h: 0.75 },
      { x: 8.6, y: 81, rx: 4.6, ry: 5.0, h: 0.8 },
      // Then one right across.
      { x: 6.4, y: 92, rx: 8.2, ry: 4.6, h: 0.85 },
      { x: 1.0, y: 91, rx: 4.0, ry: 5.6, h: 0.6 },
      // A firm lane between two.
      { x: 1.6, y: 103, rx: 4.2, ry: 5.0, h: 0.8 },
      { x: 9.8, y: 105, rx: 4.0, ry: 5.4, h: 0.9 },
      // The last and highest.
      { x: 4.2, y: 116, rx: 7.4, ry: 5.0, h: 1.0 },
      { x: 9.6, y: 117, rx: 4.6, ry: 4.2, h: 0.75 },
    ],
  },

  floors: [
    { x0: 6, y0: 1, x1: 36, y1: 25, mat: 'pavement' },
    { x0: 8, y0: 3, x1: 34, y1: 23, mat: 'concrete' },
    { x0: 8, y0: 18, x1: 26, y1: 23, mat: 'tile' },
  ],

  walls: [
    // Outer shell of the building.
    { x: 8, y: 3, dir: 'x', plan: 'TTT#w##w###w##w####wT#wTTT' },
    { x: 8, y: 3, dir: 'y', plan: 'TT#ww###w###...##ww#' },
    { x: 8, y: 23, dir: 'x', plan: '#-ww.-##-ww-.#-w-.-ww-##w#', skin: 'shop' },
    { x: 34, y: 3, dir: 'y', plan: 'T#w##..##w##-..-#w##' },
    // Storage room holding the crate.
    { x: 27, y: 3, dir: 'y', plan: '#w##-..#', skin: 'brick' },
    { x: 27, y: 11, dir: 'x', plan: '##-..##', skin: 'brick' },
    // Shops along the street.
    { x: 8, y: 18, dir: 'x', plan: '##-.##w-###..#-w##', skin: 'brick' },
    { x: 17, y: 18, dir: 'y', plan: '#-..#', skin: 'brick' },
    { x: 26, y: 18, dir: 'y', plan: '##..#', skin: 'brick' },
    // What is left of a partition in the hall.
    { x: 11, y: 8, dir: 'x', plan: '##-', skin: 'plaster' },
    { x: 17, y: 8, dir: 'x', plan: '-##w#', skin: 'plaster' },
  ],

  props: [
    // Street, south side: the covered way round.
    { kind: 'car', x: 9.2, y: 27.1, v: 0 },
    { kind: 'barrier', x: 13.3, y: 27.2 },
    { kind: 'bus', x: 18.6, y: 27.0 },
    { kind: 'rubble', x: 23.7, y: 27.3, v: 1 },
    { kind: 'car', x: 27.6, y: 27.2, v: 1 },
    { kind: 'barrier', x: 31.6, y: 27.4 },
    { kind: 'dumpster', x: 33.0, y: 24.4, v: 0 },
    { kind: 'lamp', x: 18.2, y: 24.4 },
    { kind: 'lamp', x: 29.6, y: 24.4 },
    // East side.
    { kind: 'rubble', x: 35.0, y: 26.6, v: 2 },
    { kind: 'dumpster', x: 35.4, y: 21.2, turn: true, v: 1 },
    { kind: 'barrier', x: 35.7, y: 17.2, turn: true },
    { kind: 'rubble', x: 35.3, y: 13.2, v: 3 },
    { kind: 'barrels', x: 36.4, y: 6.6 },
    // Forecourt, west side.
    { kind: 'car', x: 4.3, y: 17.6, turn: true, v: 2 },
    { kind: 'rubble', x: 6.4, y: 21.2, v: 4 },
    { kind: 'barrier', x: 6.0, y: 12.6, turn: true },
    { kind: 'lamp', x: 6.5, y: 8.4 },
    { kind: 'car', x: 3.4, y: 6.0, turn: true, v: 1 },
    { kind: 'tree', x: 1.9, y: 11.6 },
    { kind: 'barrels', x: 6.6, y: 4.2 },
    // Hall: the short, open way.
    { kind: 'column', x: 12.5, y: 12.2 },
    { kind: 'column', x: 18.0, y: 12.2 },
    { kind: 'column', x: 23.5, y: 12.2 },
    { kind: 'column', x: 23.5, y: 7.0 },
    { kind: 'stump', x: 15.2, y: 15.9 },
    { kind: 'rubble', x: 11.0, y: 16.0, v: 5 },
    { kind: 'slab', x: 15.3, y: 10.4 },
    { kind: 'rubble', x: 19.8, y: 15.3, v: 6 },
    { kind: 'counter', x: 20.6, y: 10.0 },
    { kind: 'rubble', x: 25.1, y: 9.9, v: 7 },
    { kind: 'tree', x: 13.4, y: 5.4 },
    { kind: 'shelf', x: 18.6, y: 4.0 },
    { kind: 'barrels', x: 25.6, y: 4.4 },
    // Shops.
    { kind: 'counter', x: 11.6, y: 20.8 },
    { kind: 'shelf', x: 14.6, y: 18.7 },
    { kind: 'counter', x: 20.6, y: 20.4, turn: true },
    { kind: 'shelf', x: 24.2, y: 18.7 },
    // Back room south of the storage.
    { kind: 'rubble', x: 31.6, y: 15.4, v: 8 },
    { kind: 'shelf', x: 29.0, y: 21.9 },
    { kind: 'counter', x: 29.4, y: 18.4 },
    // Storage.
    { kind: 'shelf', x: 29.6, y: 3.7 },
    { kind: 'dumpster', x: 30.2, y: 8.0, v: 1 },
    // Lookout towers.
    { kind: 'tower', x: 36.4, y: 3.4 },
    { kind: 'tower', x: 24.1, y: 21.1 },
    // The road.
    { kind: 'lamp', x: 10.2, y: 32.6 },
    { kind: 'car', x: 2.6, y: 37.2, turn: true, v: 1 },
    { kind: 'barrier', x: 8.3, y: 41.4 },
    { kind: 'rubble', x: 1.5, y: 44.6, v: 9 },
    { kind: 'lamp', x: 10.2, y: 48.4 },
    { kind: 'tree', x: 0.75, y: 53.2 },
    { kind: 'bus', x: 9.2, y: 59.6, turn: true },
    { kind: 'lamp', x: 0.8, y: 64.6 },
    { kind: 'car', x: 2.2, y: 73.6, turn: true, v: 0 },
    { kind: 'tree', x: 10.25, y: 73.0 },
    { kind: 'barrels', x: 8.9, y: 78.6 },
    { kind: 'barrier', x: 2.6, y: 84.6 },
    { kind: 'lamp', x: 10.2, y: 87.4 },
    { kind: 'car', x: 8.4, y: 93.0, v: 2 },
    { kind: 'dumpster', x: 9.2, y: 99.2, v: 0 },
    { kind: 'tree', x: 0.75, y: 98.2 },
    { kind: 'bus', x: 1.9, y: 105.4, turn: true },
    { kind: 'barrier', x: 7.2, y: 109.6 },
    { kind: 'lamp', x: 0.8, y: 111.6 },
    { kind: 'car', x: 9.3, y: 116.4, turn: true, v: 1 },
    { kind: 'barrels', x: 9.5, y: 122.6 },
    { kind: 'shelter', x: 2.0, y: 126.8 },
    { kind: 'lamp', x: 10.2, y: 124.6 },
  ],

  signs: [
    { x: 14.05, y: 23, z: 1.62, text: 'CAFE' },
    { x: 30.1, y: 23, z: 1.62, text: 'RADIO' },
  ],

  patrols: [
    {
      // Walks the length of the hall and back.
      outfit: 0,
      route: [
        { x: 11.2, y: 13.8, look: [{ angle: 180, hold: 1.4 }, { angle: 250, hold: 1.2 }] },
        { x: 16.6, y: 13.8 },
        { x: 22.0, y: 13.2, look: [{ angle: 60, hold: 1.2 }] },
        { x: 25.2, y: 13.6, look: [{ angle: 90, hold: 1.4 }, { angle: 0, hold: 1.3 }] },
        { x: 22.0, y: 13.2 },
        { x: 16.6, y: 13.8, look: [{ angle: 270, hold: 1.5 }] },
      ],
      // Hall, shops, and back through the walls between them.
      ghostRoute: [
        { x: 21.5, y: 12.6, look: [{ angle: 300, hold: 1.2 }] },
        { x: 21.5, y: 20.6, look: [{ angle: 90, hold: 1.4 }] },
        { x: 12.6, y: 20.6, look: [{ angle: 180, hold: 1.2 }] },
        { x: 12.6, y: 14.2, look: [{ angle: 270, hold: 1.4 }] },
      ],
    },
    {
      // Checks the storage door, then the back room.
      outfit: 1,
      route: [
        { x: 30.9, y: 12.8, look: [{ angle: 90, hold: 1.3 }] },
        { x: 30.9, y: 10.0, look: [{ angle: 250, hold: 1.8 }, { angle: 180, hold: 1.2 }] },
        { x: 30.9, y: 12.8 },
        { x: 28.6, y: 16.2, look: [{ angle: 180, hold: 1.6 }, { angle: 70, hold: 1.6 }] },
      ],
    },
    {
      // Paces the street in front of the shops.
      outfit: 2,
      route: [
        { x: 11.0, y: 25.2, look: [{ angle: 180, hold: 1.0 }, { angle: 120, hold: 1.4 }] },
        { x: 21.6, y: 25.2, look: [{ angle: 270, hold: 1.6 }] },
        { x: 31.4, y: 25.4, look: [{ angle: 60, hold: 1.4 }, { angle: 0, hold: 1.4 }] },
        { x: 23.0, y: 25.2, look: [{ angle: 90, hold: 1.4 }] },
      ],
      // Street, back room, east side.
      ghostRoute: [
        { x: 30.4, y: 25.0, look: [{ angle: 100, hold: 1.4 }] },
        { x: 30.4, y: 17.0, look: [{ angle: 200, hold: 1.4 }] },
        { x: 36.0, y: 15.2, look: [{ angle: 90, hold: 1.4 }] },
        { x: 36.0, y: 24.0, look: [{ angle: 150, hold: 1.2 }] },
      ],
    },
    {
      // Lookout over the storage room and the crate.
      outfit: 3,
      scout: true,
      route: [{ x: 36.4, y: 3.4, look: [{ angle: 160, hold: 3 }, { angle: 90, hold: 2.5 }, { angle: 20, hold: 2.5 }] }],
    },
    {
      // Lookout over the shops, turning between the hall and the street.
      outfit: 3,
      scout: true,
      route: [{ x: 24.1, y: 21.1, look: [{ angle: 245, hold: 2.4 }, { angle: 150, hold: 2.6 }] }],
    },
  ],

  items: [{ type: 'crate', x: 32.2, y: 4.9 }],
};

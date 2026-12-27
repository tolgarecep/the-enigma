/**
 * Every tuning value lives here. World units: 1 unit = 1 floor tile (roughly 0.9 m).
 * Times are seconds, speeds are units per second, weights are kilograms, angles are degrees.
 */
export const TUNING = {
  player: {
    walkSpeed: 3.0,
    crouchSpeed: 1.55,
    /** Seconds from standstill to full speed, and from full speed to standstill, with no load. */
    accelTime: 0.2,
    stopTime: 0.13,
    radius: 0.33,
    /** Height an enemy has to be able to see. Crouched, this must be lower than low cover. */
    standHeight: 1.6,
    crouchHeight: 0.8,
    /** Reach for picking things up, and how long the lift takes. */
    reach: 1.15,
    liftTime: 0.55,
  },

  weight: {
    /**
     * Speed multiplier = 1 / (1 + total carried kg / halfSpeedLoad).
     * At halfSpeedLoad kilograms he moves at half speed. Any number of items can add up.
     */
    halfSpeedLoad: 60,
    /** He never gets slower than this fraction of normal speed. */
    minFactor: 0.3,
    /** Kilograms that fill the load bar in the HUD. */
    hudFull: 60,
  },

  /**
   * Balancing a load. Tip runs from -1 (falling to his left) to 1 (falling to his right).
   * Turning swings the weight outward, so he has to lean into the turn to hold it.
   */
  balance: {
    /** Kilograms at which the numbers below apply. Lighter loads tip less, heavier ones more. */
    referenceLoad: 34,
    /** Tip gained by a 90 degree turn at full loaded walking speed. */
    tipPerQuarterTurn: 0.55,
    /** Turning while crouched tips him this much as far. */
    crouchFactor: 0.55,
    /** Once tipping past steadyZone, it grows by this fraction of itself per second while walking. */
    growth: 1,
    steadyZone: 0.12,
    /** Tip that settles by itself each second, inside the steady zone or standing still. */
    settleRate: 0.9,
    /** Tip corrected per second while leaning. Lean too long and he goes over the other way. */
    leanRate: 1.6,
    /** Seconds lost on one knee when he goes over. */
    stumbleTime: 1,
    /** How far the load is thrown to the side he falls, in tiles, and its seconds in the air. */
    throwDistance: 1.8,
    throwTime: 0.4,
  },

  /** Sand underfoot on the road. Everything here applies in full once it is `deep` tiles deep. */
  dunes: {
    deep: 0.3,
    /** Fraction of his speed lost to it, and a further fraction per tile climbed per tile walked. */
    drag: 0.42,
    climb: 0.8,
    /** How hard uneven footing rocks the load, in tip per second. */
    sway: 0.75,
    /** Fraction of his natural steadiness (balance.settleRate) lost on it. */
    unsteady: 0.85,
  },

  /** The title over the road: seconds for the bars to close, the letters to form, hold and go. */
  title: { bars: 1.3, appear: 2.4, hold: 3.6, vanish: 1.8 },

  /** After the delivery. Times in seconds; those for the pick-up count from the click. */
  story: {
    arrive: 2.6,
    /** The call screen opening, letters per second of each voice, and the beat before the prompt. */
    open: 1.1,
    capsuleRate: 13,
    manRate: 17,
    beat: 0.5,
    /** Screen closed, drone overhead, wait before it climbs, and the cut to the safehouse. */
    close: 0.5,
    grip: 3.4,
    hold: 0.7,
    gone: 8.6,
    /** Height of the drone above the feet of the man it carries. */
    hang: 2.25,
  },

  items: {
    /** `health` is how many drops it takes to break it, which ends the run. */
    crate: { name: 'SUPPLY CRATE', weight: 34, health: 3 },
  },

  /** What a dropped load does to anyone who hears it: they stop and look that way. */
  noise: {
    /** How far it carries, in tiles, walls or not. */
    radius: 7,
    turnRate: 100,
    /** Seconds they keep looking once they face it. */
    listenTime: 2,
  },

  /** Sound volume, 0 to 1. */
  volume: 0.6,

  enemy: {
    walkSpeed: 1.15,
    /** Degrees per second while walking a route, and while glancing around at a stop. */
    turnRate: 150,
    lookTurnRate: 75,
    /** Degrees per second while following something he has noticed. */
    trackTurnRate: 60,
    eyeHeight: 1.65,
    viewDistance: 6.5,
    /** Full width of the view cone. */
    viewAngle: 64,
  },

  /** Lookouts posted on towers. From up there they see over walls, but not through them. */
  scout: {
    /** Height of the platform. The eyes are enemy.eyeHeight above this. Tall walls are 2.35. */
    towerHeight: 2.6,
    lookTurnRate: 40,
    viewDistance: 8,
    viewAngle: 46,
  },

  /** What lifting the crate sets off: the sun goes down and some of the scavengers change. */
  night: {
    /** Seconds from the last sunlight to full dark. Those who change are gone for that long. */
    duskTime: 6,
  },

  /** Ghosts drift through walls, but walls still block their sight. */
  ghost: {
    speed: 1.25,
    viewDistance: 5,
    viewAngle: 76,
  },

  suspicion: {
    /** Seconds in view until caught, at touching distance and at the far end of the cone. */
    fillTimeNear: 0.35,
    fillTimeFar: 1.7,
    /** Seconds for a full meter to drain once line of sight is broken. */
    drainTime: 2.2,
    /** Above this he stops walking and turns toward what he saw. */
    noticeAt: 0.12,
  },

  camera: {
    /** Screen pixels (internal resolution) of look-ahead at full walking speed. */
    lookAhead: { x: 46, y: 26 },
    /** Seconds the camera takes to settle. Higher is lazier. */
    smoothTime: 0.42,
    /** Screen pixels visible past the outermost edge of the level. */
    margin: 44,
  },

  /** Internal resolution aimed for. The window picks the nearest whole-number pixel scale. */
  view: { width: 480, height: 270 },

  /** Simulation steps per second. */
  tickRate: 60,
} as const;

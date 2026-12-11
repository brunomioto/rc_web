// Map colours with one meaning each, shared by every step.
//   river      the network (teal); ramps over reaches use viridis
//   dam        removable barriers (orange), never used for anything else
//   natural    waterfalls and other natural barriers (blue)
//   problem    red is reserved for what could not be placed or went wrong
//   placed     a barrier that landed on the network, in the snapping step (the UI accent)
// Orange and blue stay apart for the common colour-vision deficiencies, and none
// of the three sits on the viridis ramp that colours reaches.
/** The map has no basemap, so it follows the colour scheme of the page (read once, at load). */
export const DARK = typeof matchMedia === 'function' && matchMedia('(prefers-color-scheme: dark)').matches;
export const MAP_BG = DARK ? '#161d23' : '#eef2f5';
export const RIVER = DARK ? '#4fa6bf' : '#2a788e';
export const RIVER_MUTED = DARK ? '#455560' : '#b8c4cc';
export const RIVER_REMOVED = DARK ? '#33424c' : '#c9d1d6';
/** Kept network behind barrier markers: a grey darker than RIVER_REMOVED, so pruned streams read apart. */
export const RIVER_BACKDROP = DARK ? '#7a8f9c' : '#6f7f8a';
/** Reach ramp, low to high: viridis; on a dark map it starts lighter so the low end stays visible (>= 3:1). */
export const RAMP = DARK ? ['#8573e0', '#4f9bd9', '#2fb3a8', '#5fd08a', '#a6e05a', '#fde725'] : ['#440154', '#414487', '#2a788e', '#22a884', '#7ad151', '#fde725'];
export const DAM = '#e8710a';
/** Dark map: the light-map blue is too dim on #161d23, so it is lifted (about 6:1). */
export const NATURAL = DARK ? '#7aa2ff' : '#1d4ed8';
export const PROBLEM = '#d62d20';
/** Ring around point markers so they separate from lines and from each other, on either map. */
export const HALO = '#ffffff';

/** Placed barriers take the UI accent, the colour of "this worked"; orange beside red read as a second warning. */
export const PLACED = DARK ? '#4aa3c4' : '#1f6f8b';

/** Barrier status in the snapping step: placed dams in the accent, natural barriers keep their own colour. */
export const STATUS_COLORS: Record<string, string> = {
  ok: PLACED,
  natural: NATURAL,
  unsnapped: PROBLEM,
  /** Left out by the user's own pruning: not a problem, so a quiet grey. */
  pruned: DARK ? '#8b9aa6' : '#7b8b96',
  duplicate: '#8d6e63',
  headwater: '#7e57c2',
  outlet: '#7e57c2',
  confluence: '#7e57c2',
};

/** Width of the stroke that draws a ring marker, on the map and in the legends. */
export const RING_WIDTH = 2;

/** Inline style of a legend or swatch dot: filled, or a ring like its map marker. */
export function markerStyle(color: string, ring?: boolean): Record<string, string> {
  return ring ? { background: 'transparent', border: `${RING_WIDTH}px solid ${color}` } : { background: color };
}

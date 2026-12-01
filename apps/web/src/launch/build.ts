/**
 * How the knight builds itself. The mark is one ribbon of ink, so each piece is the centre line of one
 * stroke of it (in the mark's own 480-unit box); the artwork is revealed through a thick stroke that
 * draws along that line, which grows the ribbon exactly as drawn. The crest of the neck is first, then
 * the brow and muzzle and the throat's curl, and the three flourishes at the foot last.
 * Times are Jitter frames (60 fps) and all finish before the glide starts at frame 60.
 */
export interface BuildPiece {
  name: string;
  /** Centre line of the stroke, in the mark's box (starts where the stroke starts growing). */
  d: string;
  t0: number;
  t1: number;
}

/** Wider than the ribbon (about 17 units) so the reveal never clips it, narrow enough not to uncover a neighbour early. */
export const BUILD_STROKE = 34;

export const BUILD_PIECES: readonly BuildPiece[] = [
  { name: 'crest', d: 'M258.7,83.3 C236.7,100 203.3,114.7 181.3,132 C154.7,154.7 148,193.3 148,220 C149.3,245.3 163.3,258.7 183.3,273.3 C203.3,288 214.7,308 214.7,333.3', t0: 4, t1: 34 },
  { name: 'face', d: 'M269.3,73.3 C269.3,93.3 266.7,110 281.3,123.3 C298,138.7 297.3,152 310.7,168 C324,182.7 337.3,192 335.3,204 C332,217.3 324,224 317.3,223.3 C304,222 300,212 290.7,206.7 C276.7,200 263.3,201.3 248,202', t0: 14, t1: 42 },
  { name: 'throat', d: 'M234.7,160 C234.7,176.7 240,193.3 256.7,210 C276.7,230 292,245.3 294.7,270 C297.3,293.3 290.7,318.7 276.7,332', t0: 24, t1: 50 },
  { name: 'left', d: 'M214.7,336.7 C200,356.7 166.7,370 143.3,383.3 C123.3,394.7 110,410 102,423.3', t0: 34, t1: 54 },
  { name: 'right', d: 'M220,341.3 C243.3,360 266.7,368 300,370 C333.3,372 360,393.3 384,398', t0: 38, t1: 60 },
  { name: 'middle', d: 'M243.3,360 C256.7,380 263.3,396.7 283.3,410 C306.7,423.3 326.7,426.7 341.3,448', t0: 42, t1: 60 },
] as const;

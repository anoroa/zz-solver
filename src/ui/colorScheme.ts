import type { Face, FaceletColor } from '../cube';

export interface ColorMeta {
  /** Face letter used in the facelet model. */
  readonly code: FaceletColor;
  /** Colour name shown in the palette. */
  readonly name: string;
  /** Face name for the same letter. */
  readonly faceName: string;
  /** Display colour (UI + 3D stickers). */
  readonly hex: string;
}

/**
 * Fixed ZZ Studio colour scheme (Western / BOY):
 * U white, R red, F green, D yellow, L orange, B blue.
 */
export const COLOR_META: Record<Face, ColorMeta> = {
  U: { code: 'U', name: 'White', faceName: 'Up', hex: '#f3f6fc' },
  R: { code: 'R', name: 'Red', faceName: 'Right', hex: '#e5484d' },
  F: { code: 'F', name: 'Green', faceName: 'Front', hex: '#2fbf71' },
  D: { code: 'D', name: 'Yellow', faceName: 'Down', hex: '#f7d046' },
  L: { code: 'L', name: 'Orange', faceName: 'Left', hex: '#ff8a3d' },
  B: { code: 'B', name: 'Blue', faceName: 'Back', hex: '#3d7bff' },
};

export const COLOR_ORDER: readonly FaceletColor[] = ['U', 'R', 'F', 'D', 'L', 'B'];

/** Net display order: U on top, then L F R B, then D underneath. */
export const NET_ORDER: readonly Face[] = ['U', 'L', 'F', 'R', 'B', 'D'];

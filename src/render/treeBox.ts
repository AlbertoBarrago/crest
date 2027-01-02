export type TreeSpecies = "fir" | "broadleaf";

/** Metres, of a tree of size 1. The pictures are framed by these, so a crown must stay inside them. */
export const TREE_BOX: Record<TreeSpecies, { width: number; height: number }> = {
  fir: { width: 7, height: 12 },
  broadleaf: { width: 9, height: 9.5 },
};

/** A paint, given as 0xrrggbb, the way style sheets want it. */
export const cssColor = (color: number): string => `#${color.toString(16).padStart(6, "0")}`;

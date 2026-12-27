/**
 * What the server has to know of a binary pose to pass it on: that it is one, and where the car's
 * number goes. It is apart from `poseCodec.ts` so that the server does not drag in the car itself.
 */

/** First byte of a binary message, to tell this one from any added later. */
export const POSE_KIND = 1;
/** Where the car's number is, for the server to fill in without decoding the rest. */
export const CAR_BYTE = 1;
export const POSE_BYTES = 85;

export const isPoseMessage = (message: ArrayBuffer): boolean =>
  message.byteLength === POSE_BYTES && new Uint8Array(message)[0] === POSE_KIND;

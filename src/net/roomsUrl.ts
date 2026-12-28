/** The room server of the published game. Its address is public: what it lets in is checked over there. */
const PUBLISHED: string | null = "wss://crest-rooms.albertobarrago.workers.dev";

/** Where rooms are, as a WebSocket address with no path, or null where there are none to play in. */
export const ROOMS_URL: string | null =
  (import.meta.env.VITE_ROOMS_URL as string | undefined) ?? (import.meta.env.DEV ? "ws://localhost:8787" : PUBLISHED);

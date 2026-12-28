import { renderMenuMusic } from "./menuSynth";
import { MUSIC_RATE } from "./musicRate";

const music = renderMenuMusic(MUSIC_RATE);
postMessage(music, { transfer: [music.left.buffer, music.right.buffer] });

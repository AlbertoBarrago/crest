import type { CommentaryLanguage } from "../settings/settings";
import { ENGLISH } from "./commentaryEnglish";
import type { Language } from "./commentaryLanguage";
import { SARDINIAN } from "./commentarySardinian";

/** Every language the commentary can be in. */
export const LANGUAGES: Record<CommentaryLanguage, Language> = { en: ENGLISH, sc: SARDINIAN };

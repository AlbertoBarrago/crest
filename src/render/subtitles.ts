export interface Subtitles {
  /**
   * Shows a line, or nothing with `null`.
   *
   * @param language Of the text, as in the `lang` of a page.
   * @param spoken Whether a voice reads it too: a screen reader must not speak over that.
   */
  show(text: string | null, language: string, spoken: boolean): void;
}

/** What the commentator says, as text over the picture. Where it goes is in index.html. */
export function createSubtitles(document: Document): Subtitles {
  const box = Object.assign(document.createElement("p"), { id: "subtitles" });
  box.setAttribute("aria-live", "off");
  document.body.append(box);

  return {
    show(text, language, spoken) {
      if (text === null) {
        box.replaceChildren();
        return;
      }
      box.setAttribute("aria-live", spoken ? "off" : "polite");
      box.lang = language;
      box.replaceChildren(Object.assign(document.createElement("span"), { textContent: text }));
    },
  };
}

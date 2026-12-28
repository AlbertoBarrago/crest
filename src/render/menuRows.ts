export interface MenuRows {
  /** Goes to the next row that has something to choose, or to the one before. Stops at the ends. */
  move(step: 1 | -1): void;
  /** Changes the choice of the row in focus: the option beside the chosen one, or a switch on or off. */
  change(step: 1 | -1): void;
}

type Control = HTMLInputElement | HTMLButtonElement;

/**
 * Moves about a menu laid out in rows, one choice each, the way games do: up and down between the
 * rows, left and right within one. The controls stay native, and Tab goes through them as always.
 */
export function createMenuRows(document: Document, rows: readonly HTMLElement[]): MenuRows {
  // A row may be a control by itself, as the button that starts is.
  const controlsOf = (row: HTMLElement): Control[] =>
    [row, ...row.querySelectorAll<HTMLElement>("*")].filter(
      (element): element is Control => element.matches("input:not(:disabled), button:not(:disabled)") && !element.closest("[hidden]"),
    );
  const inFocus = (): HTMLElement | undefined => rows.find((row) => row.contains(document.activeElement));
  const isOn = (control: Control): boolean => "checked" in control && control.checked;

  return {
    move(step) {
      const open = rows.filter((row) => controlsOf(row).length > 0);
      const current = open.findIndex((row) => row === inFocus());
      const next = open[current === -1 ? 0 : current + step];
      if (!next) return;
      const controls = controlsOf(next);
      (controls.find(isOn) ?? controls[0])?.focus();
    },
    change(step) {
      const row = inFocus();
      const controls = (row ? controlsOf(row) : []).filter((control) => control instanceof HTMLInputElement);
      const [first] = controls;
      const target = first?.type === "checkbox" ? first : controls[controls.findIndex(isOn) + step];
      const wanted = target?.type === "checkbox" ? step === 1 : true;
      if (!target || target.checked === wanted) return;
      target.checked = wanted;
      target.focus();
      target.dispatchEvent(new Event("change", { bubbles: true }));
    },
  };
}

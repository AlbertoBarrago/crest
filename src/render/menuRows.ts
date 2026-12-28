export interface MenuRows {
  /** Goes to the next row that has something to choose, or to the one before. Stops at the ends. */
  move(step: 1 | -1): void;
  /** Changes the choice of the row in focus: the option beside the chosen one, a switch, a level, or the control beside a button or a field. */
  change(step: 1 | -1): void;
  /** Presses what is in focus, as Enter or Space would. With nothing in focus it only goes to the first row. */
  press(): void;
}

type Control = HTMLInputElement | HTMLButtonElement | HTMLSelectElement;

/**
 * Moves about a menu laid out in rows, one choice each, the way games do: up and down between the
 * rows, left and right within one. The controls stay native, and Tab goes through them as always.
 */
export function createMenuRows(document: Document, rows: readonly HTMLElement[]): MenuRows {
  // A row may be a control by itself, as the button that starts is.
  const controlsOf = (row: HTMLElement): Control[] =>
    [row, ...row.querySelectorAll<HTMLElement>("*")].filter(
      (element): element is Control =>
        element.matches("input:not(:disabled), button:not(:disabled), select:not(:disabled)") && !element.closest("[hidden]"),
    );
  const inFocus = (): HTMLElement | undefined => rows.find((row) => row.contains(document.activeElement));
  const isOn = (control: Control): boolean => "checked" in control && control.checked;
  const report = (control: Control, type: "input" | "change"): void => void control.dispatchEvent(new Event(type, { bubbles: true }));

  const move = (step: 1 | -1): void => {
    const open = rows.filter((row) => controlsOf(row).length > 0);
    const current = open.findIndex((row) => row === inFocus());
    const next = open[current === -1 ? 0 : current + step];
    if (!next) return;
    const controls = controlsOf(next);
    (controls.find(isOn) ?? controls[0])?.focus();
  };

  return {
    move,
    change(step) {
      const row = inFocus();
      const controls = row ? controlsOf(row) : [];
      const focused = controls.find((control) => control === document.activeElement);
      // Nothing to change in these: on to what is beside them.
      if (focused instanceof HTMLButtonElement || focused?.type === "text") {
        controls[controls.indexOf(focused) + step]?.focus();
        return;
      }
      if (focused instanceof HTMLSelectElement) {
        const wanted = focused.selectedIndex + step;
        if (wanted < 0 || wanted >= focused.options.length) return;
        focused.selectedIndex = wanted;
        report(focused, "change");
        return;
      }
      if (focused?.type === "range") {
        if (step === 1) focused.stepUp();
        else focused.stepDown();
        report(focused, "input");
        return;
      }
      const choices = controls.filter((control) => control instanceof HTMLInputElement);
      const [first] = choices;
      const target = first?.type === "checkbox" ? first : choices[choices.findIndex(isOn) + step];
      if (target?.type !== "checkbox" && target?.type !== "radio") return;
      const wanted = target.type === "checkbox" ? step === 1 : true;
      if (target.checked === wanted) return;
      target.checked = wanted;
      target.focus();
      report(target, "change");
    },
    press() {
      const row = inFocus();
      const focused = row && controlsOf(row).find((control) => control === document.activeElement);
      if (!focused) move(1);
      else if (focused instanceof HTMLButtonElement || focused.type === "checkbox") focused.click();
      // In a field, Enter sends its form.
      else focused.form?.requestSubmit();
    },
  };
}

/**
 * Fresh id per page load. Deliberately not persisted: "Duplicate tab" and dragging a tab
 * into its own window copy sessionStorage, and two windows sharing one id silently ignore
 * each other's reactions.
 */
export function participantId(): string {
  return `peer-${Math.random().toString(36).slice(2, 6)}`;
}

export const PRESETS = ["👍", "❤️", "👏", "🎉", "🤔", "👎"];

/** The bar lives in the app, not in the package — this is the demo's own three lines of it. */
export function renderBar(onPick: (emoji: string) => void): void {
  const bar = document.getElementById("bar");
  if (!bar)
    return;

  for (const emoji of PRESETS) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = emoji;
    button.addEventListener("click", () => onPick(emoji));
    bar.append(button);
  }
}

import type { ReactionsInstance } from "../reactions";
import type { FlyingReaction } from "../types";

export interface RenderReactionsOptions {
  reactions: ReactionsInstance;
  /** element the overlay is placed in; defaults to a fixed, viewport-sized overlay on body */
  container?: HTMLElement;
  /** particle content; a string becomes a text node, so custom markup has to arrive as a Node */
  render?: (reaction: FlyingReaction) => Node | string;
  /** caption under the particle — usually the sender's name from your own roster */
  label?: (reaction: FlyingReaction) => string | null | undefined;
  zIndex?: number;
}

export interface ReactionsRenderer {
  destroy: () => void;
}

const STYLE_ID = "live-reactions-style";

/**
 * Particles are DOM nodes rather than canvas draws on purpose: apps put animated
 * GIFs and custom images in reactions, and a canvas would freeze them on frame one.
 */
export const REACTION_CSS = `
.lr-overlay{position:absolute;inset:0;pointer-events:none;overflow:hidden}
.lr-overlay[data-fixed=true]{position:fixed}
.lr-reaction{position:absolute;bottom:0;display:flex;flex-direction:column;align-items:center;gap:4px;line-height:1;font-size:var(--lr-size,2rem);will-change:transform,opacity;animation:lr-float var(--lr-duration,3000ms) ease-out forwards}
.lr-reaction[data-state=gathering]{animation:lr-gather 900ms ease-in-out infinite}
.lr-reaction img{display:block;width:1em;height:1em;object-fit:contain}
.lr-label{max-width:var(--lr-label-max-width,140px);overflow:hidden;white-space:nowrap;text-overflow:ellipsis;padding:2px 7px;border-radius:100px;font:600 11px/1.3 var(--lr-font,system-ui,sans-serif);color:var(--lr-label-color,#fff);background:var(--lr-label-background,rgba(0,0,0,.55))}
@keyframes lr-float{
0%{transform:translate(-50%,0) scale(.5);opacity:0}
12%{transform:translate(-50%,-20px) scale(var(--lr-scale,1));opacity:1}
100%{transform:translate(calc(-50% + var(--lr-drift,0px)),calc(-1 * var(--lr-rise,80vh))) scale(var(--lr-scale,1));opacity:0}
}
@keyframes lr-gather{
0%,100%{transform:translate(-50%,-22px) scale(var(--lr-scale,1)) rotate(-3deg)}
50%{transform:translate(-50%,-28px) scale(calc(var(--lr-scale,1) * 1.06)) rotate(3deg)}
}
@media (prefers-reduced-motion:reduce){
.lr-reaction{animation-name:lr-hold}
.lr-reaction[data-state=gathering]{animation:none;transform:translate(-50%,-22px) scale(var(--lr-scale,1))}
@keyframes lr-hold{0%{transform:translate(-50%,-20px) scale(var(--lr-scale,1));opacity:0}15%,70%{opacity:1}100%{transform:translate(-50%,-20px) scale(var(--lr-scale,1));opacity:0}}
}
`;

/** Injects the stylesheet once per document; safe to call from any renderer. */
export function ensureReactionStyles(): void {
  if (typeof document === "undefined" || document.getElementById(STYLE_ID))
    return;

  const style = document.createElement("style");
  style.id = STYLE_ID;
  style.textContent = REACTION_CSS;
  document.head.append(style);
}

/** Per-particle values the CSS animation reads; keeps randomness out of the stylesheet. */
export function reactionStyle(reaction: FlyingReaction): Record<string, string> {
  return {
    "left": `${reaction.x * 100}%`,
    "--lr-duration": `${Math.round(reaction.duration)}ms`,
    "--lr-drift": `${Math.round(reaction.drift * 60)}px`,
    "--lr-scale": reaction.scale.toFixed(2),
  };
}

/**
 * Paints the reactions of an instance into an overlay and keeps it in sync.
 *
 * @example
 * const renderer = renderReactions({
 *   reactions,
 *   label: reaction => participants[reaction.senderId]?.name,
 * });
 *
 * // later
 * renderer.destroy();
 */
export function renderReactions(options: RenderReactionsOptions): ReactionsRenderer {
  const { reactions, container, render, label, zIndex = 50 } = options;

  ensureReactionStyles();

  const overlay = document.createElement("div");
  overlay.className = "lr-overlay";
  overlay.setAttribute("aria-hidden", "true");
  overlay.style.zIndex = String(zIndex);
  if (!container)
    overlay.dataset.fixed = "true";
  (container ?? document.body).append(overlay);

  const nodes = new Map<string, HTMLElement>();
  let frame: number | null = null;

  /** Keeps the caption in step with a cluster that is still growing (for example "Ann +4"). */
  const syncCaption = (node: HTMLElement, reaction: FlyingReaction): void => {
    const caption = label?.(reaction);
    const pill = node.querySelector<HTMLElement>(".lr-label");

    if (!caption) {
      pill?.remove();
      return;
    }

    if (pill) {
      if (pill.textContent !== caption)
        pill.textContent = caption;
      return;
    }

    const created = document.createElement("span");
    created.className = "lr-label";
    created.textContent = caption;
    node.append(created);
  };

  const paint = (): void => {
    frame = null;

    const seen = new Set<string>();

    for (const reaction of reactions.getSnapshot()) {
      seen.add(reaction.key);

      const existing = nodes.get(reaction.key);
      if (existing) {
        // A gathering cluster keeps growing in place: scale, count and caption follow it.
        existing.style.setProperty("--lr-scale", reaction.scale.toFixed(2));
        existing.dataset.count = String(reaction.count);
        syncCaption(existing, reaction);
        continue;
      }

      const node = document.createElement("div");
      node.className = "lr-reaction";
      node.dataset.state = reaction.state;
      node.dataset.count = String(reaction.count);
      for (const [property, value] of Object.entries(reactionStyle(reaction)))
        node.style.setProperty(property, value);

      const content = render?.(reaction) ?? reaction.emoji;
      const body = document.createElement("span");
      if (typeof content === "string")
        body.textContent = content;
      else body.append(content);
      node.append(body);

      syncCaption(node, reaction);

      nodes.set(reaction.key, node);
      overlay.append(node);
    }

    for (const [key, node] of nodes) {
      if (!seen.has(key)) {
        node.remove();
        nodes.delete(key);
      }
    }
  };

  const schedule = (): void => {
    if (frame !== null)
      return;
    frame = requestAnimationFrame(paint);
  };

  const unsubscribe = reactions.subscribe(schedule);
  schedule();

  return {
    destroy() {
      unsubscribe();
      if (frame !== null)
        cancelAnimationFrame(frame);
      overlay.remove();
      nodes.clear();
    },
  };
}

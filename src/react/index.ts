import type { CSSProperties, ReactElement, ReactNode } from "react";
import type { ReactionsInstance, ReactionsOptions } from "../reactions";
import type { FlyingReaction, ReactionTransport } from "../types";
import { createElement, useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { ensureReactionStyles, reactionStyle } from "../dom";
import { createReactions } from "../reactions";

const EMPTY: readonly FlyingReaction[] = Object.freeze([]);

export interface UseReactionsOptions extends Omit<ReactionsOptions, "transport"> {
  /** a factory keeps BroadcastChannel and WebSocket out of the server render */
  transport: ReactionTransport | (() => ReactionTransport);
}

export interface UseReactionsReturn {
  reactions: ReactionsInstance | null;
  list: readonly FlyingReaction[];
  /** false when the rate limit ate the reaction, or before the instance exists */
  send: (emoji: string) => boolean;
}

/**
 * Creates a reaction instance on mount and destroys it on unmount.
 *
 * @example
 * const { reactions, send } = useReactions({
 *   transport: () => websocketTransport({ url: "wss://example.com/reactions" }),
 *   selfId: user.id,
 * });
 */
export function useReactions(options: UseReactionsOptions): UseReactionsReturn {
  const { transport, ...rest } = options;
  const [instance, setInstance] = useState<ReactionsInstance | null>(null);
  const settingsRef = useRef(rest);
  settingsRef.current = rest;
  const transportRef = useRef(transport);

  useEffect(() => {
    const factory = transportRef.current;
    const created = createReactions({
      ...settingsRef.current,
      transport: typeof factory === "function" ? factory() : factory,
    });

    setInstance(created);

    return () => {
      created.destroy();
      setInstance(null);
    };
  }, []);

  const list = useSyncExternalStore(
    onChange => instance?.subscribe(onChange) ?? (() => {}),
    () => instance?.getSnapshot() ?? EMPTY,
    () => EMPTY,
  );

  const send = useCallback((emoji: string) => instance?.send(emoji) ?? false, [instance]);

  return { reactions: instance, list, send };
}

export interface LiveReactionsProps {
  reactions: ReactionsInstance | null;
  /** caption under the particle — usually the sender's name from your own roster */
  label?: (reaction: FlyingReaction) => string | null | undefined;
  /** custom caption content, keeping the built-in pill; `children` replaces the particle body */
  renderLabel?: (reaction: FlyingReaction) => ReactNode;
  /** place the overlay inside a positioned parent instead of over the whole viewport */
  inline?: boolean;
  zIndex?: number;
  children?: (reaction: FlyingReaction) => ReactNode;
}

/**
 * Overlay of flying reactions. `children` replaces a particle's content
 * (an `<img>` for custom emojis, say), `renderLabel` replaces the caption pill.
 *
 * @example
 * <LiveReactions reactions={reactions} label={r => names[r.senderId]} />
 */
export function LiveReactions(props: LiveReactionsProps): ReactElement | null {
  const { reactions, label, renderLabel, inline = false, zIndex = 50, children } = props;

  ensureReactionStyles();

  const list = useSyncExternalStore(
    onChange => reactions?.subscribe(onChange) ?? (() => {}),
    () => reactions?.getSnapshot() ?? EMPTY,
    () => EMPTY,
  );

  if (!reactions)
    return null;

  return createElement(
    "div",
    {
      "className": "lr-overlay",
      "aria-hidden": true,
      "data-fixed": inline ? undefined : "true",
      "style": { zIndex },
    },
    list.map((reaction) => {
      const caption = label?.(reaction);

      return createElement(
        "div",
        {
          "key": reaction.key,
          "className": "lr-reaction",
          "data-state": reaction.state,
          "data-count": reaction.count,
          "style": reactionStyle(reaction) as CSSProperties,
        },
        createElement("span", { key: "body" }, children ? children(reaction) : reaction.emoji),
        renderLabel
          ? createElement("span", { key: "label", className: "lr-label" }, renderLabel(reaction))
          : caption
            ? createElement("span", { key: "label", className: "lr-label" }, caption)
            : null,
      );
    }),
  );
}

import type { PropType, ShallowRef } from "vue";
import type { ReactionsInstance, ReactionsOptions } from "../reactions";
import type { FlyingReaction, ReactionTransport } from "../types";
import { defineComponent, h, onBeforeUnmount, onMounted, shallowRef, watch } from "vue";
import { ensureReactionStyles, reactionStyle } from "../dom";
import { createReactions } from "../reactions";

export interface UseReactionsOptions extends Omit<ReactionsOptions, "transport"> {
  /** a factory keeps BroadcastChannel and WebSocket out of the server render */
  transport: ReactionTransport | (() => ReactionTransport);
}

export interface UseReactionsReturn {
  reactions: ShallowRef<ReactionsInstance | null>;
  list: ShallowRef<readonly FlyingReaction[]>;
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
  const reactions = shallowRef<ReactionsInstance | null>(null);
  const list = shallowRef<readonly FlyingReaction[]>([]);

  let unsubscribe: (() => void) | null = null;

  onMounted(() => {
    const { transport, ...rest } = options;

    const instance = createReactions({
      ...rest,
      transport: typeof transport === "function" ? transport() : transport,
    });

    reactions.value = instance;
    unsubscribe = instance.subscribe(() => {
      list.value = instance.getSnapshot();
    });
  });

  onBeforeUnmount(() => {
    unsubscribe?.();
    reactions.value?.destroy();
    reactions.value = null;
    list.value = [];
  });

  return {
    reactions,
    list,
    send: (emoji: string) => reactions.value?.send(emoji) ?? false,
  };
}

/**
 * Overlay of flying reactions. The default slot replaces a particle's content
 * (an `<img>` for custom emojis, say), the `label` slot replaces the caption pill.
 *
 * @example
 * <LiveReactions :reactions="reactions" :label="r => names[r.senderId]" />
 */
export const LiveReactions = defineComponent({
  name: "LiveReactions",
  props: {
    reactions: { type: Object as PropType<ReactionsInstance | null>, default: null },
    /** caption under the particle — usually the sender's name from your own roster */
    label: {
      type: Function as PropType<(reaction: FlyingReaction) => string | null | undefined>,
      default: undefined,
    },
    /** place the overlay inside a positioned parent instead of over the whole viewport */
    inline: { type: Boolean, default: false },
    zIndex: { type: Number, default: 50 },
  },
  setup(props, { slots }) {
    const list = shallowRef<readonly FlyingReaction[]>([]);

    let unsubscribe: (() => void) | null = null;

    ensureReactionStyles();

    watch(
      () => props.reactions,
      (instance) => {
        unsubscribe?.();
        unsubscribe = null;
        list.value = [];

        if (!instance)
          return;

        unsubscribe = instance.subscribe(() => {
          list.value = instance.getSnapshot();
        });
      },
      { immediate: true },
    );

    onBeforeUnmount(() => unsubscribe?.());

    return () => {
      if (!props.reactions)
        return null;

      return h(
        "div",
        {
          "class": "lr-overlay",
          "aria-hidden": "true",
          "data-fixed": props.inline ? undefined : "true",
          "style": { zIndex: props.zIndex },
        },
        list.value.map((reaction) => {
          const caption = props.label?.(reaction);

          return h("div", {
            "key": reaction.key,
            "class": "lr-reaction",
            "data-state": reaction.state,
            "data-count": reaction.count,
            "style": reactionStyle(reaction),
          }, [
            h("span", slots.default ? slots.default({ reaction }) : reaction.emoji),
            slots.label
              ? h("span", { class: "lr-label" }, slots.label({ reaction }))
              : caption
                ? h("span", { class: "lr-label" }, caption)
                : null,
          ]);
        }),
      );
    };
  },
});

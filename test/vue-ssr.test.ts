// @vitest-environment node

import { describe, expect, it, vi } from "vitest";
import { createSSRApp, defineComponent, h } from "vue";
import { renderToString } from "vue/server-renderer";
import { LiveReactions, useReactions } from "../src/vue";

describe("vue binding under SSR", () => {
  it("renders nothing and never touches the DOM without an instance", async () => {
    const app = createSSRApp({
      render: () => h(LiveReactions, { reactions: null }),
    });

    await expect(renderToString(app)).resolves.toBe("<!---->");
  });

  it("does not build a transport on the server", async () => {
    const transport = vi.fn(() => {
      throw new Error("transport must not be created during SSR");
    });

    const Host = defineComponent({
      setup() {
        useReactions({ transport, selfId: "me" });
        return () => h("div", "board");
      },
    });

    await expect(renderToString(createSSRApp(Host))).resolves.toBe("<div>board</div>");
    expect(transport).not.toHaveBeenCalled();
  });
});

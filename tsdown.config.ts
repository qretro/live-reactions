import { defineConfig } from "tsdown";

export default defineConfig({
  entry: {
    index: "src/index.ts",
    dom: "src/dom/index.ts",
    vue: "src/vue/index.ts",
    react: "src/react/index.ts",
    broadcast: "src/transports/broadcast.ts",
    websocket: "src/transports/websocket.ts",
    echo: "src/transports/echo.ts",
  },
  format: ["esm"],
  dts: true,
  clean: true,
  treeshake: true,
  deps: {
    neverBundle: ["vue", "react"],
  },
});

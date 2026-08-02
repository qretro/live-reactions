import antfu from "@antfu/eslint-config";

export default antfu(
  {
    type: "lib",
    vue: true,
    react: true,
    stylistic: {
      quotes: "double",
      semi: true,
    },
    ignores: ["**/dist", "**/coverage"],
  },
  {
    // The React preset also lints the Vue binding, where `useReactions` is a Vue composable.
    files: ["src/vue/**", "test/vue-*.test.ts"],
    rules: {
      "react/no-unnecessary-use-prefix": "off",
      "react/rules-of-hooks": "off",
    },
  },
  {
    // Code fences in docs are examples, not modules.
    files: ["**/*.md/**"],
    rules: {
      "react-refresh/only-export-components": "off",
    },
  },
);

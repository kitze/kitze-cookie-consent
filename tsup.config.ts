import { defineConfig } from "tsup";

export default defineConfig({
  entry: {
    index: "src/index.ts",
    core: "src/core.ts",
    react: "src/react.ts",
  },
  format: ["esm"],
  dts: true,
  sourcemap: true,
  clean: false,
  splitting: true,
  target: "es2022",
  external: ["react", "react-dom", "react/jsx-runtime"],
});

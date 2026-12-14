import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  globalIgnores([
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // three's Basis transcoder, vendored as is (scripts/plaza-assets.mjs)
    "public/film/plaza/basis/**",
    // local agent worktrees (other checkouts of this repo)
    ".claude/**",
  ]),
]);

export default eslintConfig;

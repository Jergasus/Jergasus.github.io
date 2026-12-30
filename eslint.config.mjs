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
    // the engine, bundled (scripts/build-motor.ts)
    "public/caida/motor/**",
    // kept to be read, not run (archivo/LEEME.md), and what is outside git
    "archivo/**",
    "references/**",
    // local agent worktrees (other checkouts of this repo)
    ".claude/**",
  ]),
]);

export default eslintConfig;

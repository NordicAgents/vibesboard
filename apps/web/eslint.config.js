import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { fixupConfigRules } from "@eslint/compat";
import coreWebVitals from "eslint-config-next/core-web-vitals";
import prettier from "eslint-config-prettier";
import tailwind from "eslint-plugin-tailwindcss";

const __dirname = dirname(fileURLToPath(import.meta.url));

// Extend the first coreWebVitals config (which defines react/react-hooks plugins)
// to add our rule overrides alongside its existing plugin definitions
const [coreBase, ...coreRest] = coreWebVitals;

const config = [
  {
    ...coreBase,
    rules: {
      ...coreBase.rules,
      // Unescaped quotes in JSX text are style issues, not bugs
      "react/no-unescaped-entities": "warn",
      // setState inside effects is a common valid pattern
      "react-hooks/set-state-in-effect": "warn",
    },
  },
  ...coreRest,
  tailwind.configs.recommended,
  prettier,
  {
    settings: {
      tailwindcss: {
        functions: ["cn", "cva"],
        cssConfigPath: join(__dirname, "../../tailwind.lint.css"),
      },
    },
    rules: {
      "tailwindcss/no-custom-classname": "off",
      // These fixes can emit utilities or syntax unsupported by Tailwind 3.
      "tailwindcss/important-modifier-suffix": "off",
      "tailwindcss/enforces-canonical-classname": "off",
      "tailwindcss/no-unnecessary-arbitrary-value": "off",
    },
  },
];

// The plugins behind eslint-config-next still
// call rule context methods that ESLint 10 removed.
export default fixupConfigRules(config);

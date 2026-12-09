import js from "@eslint/js";
import { defineConfig } from "eslint/config";
import tseslint from "typescript-eslint";

export default defineConfig(
  js.configs.recommended,
  tseslint.configs.recommended,
  {
    files: ["**/*.ts"],
    rules: {
      curly: ["error", "all"],
      "max-lines": ["error", { max: 100 }],
      "no-ternary": "error",
      "no-restricted-syntax": [
        "error",
        {
          selector:
            ":matches(CallExpression, NewExpression) > :matches(ArrowFunctionExpression, FunctionExpression).arguments",
          message: "Pass a named function.",
        },
      ],
    },
  },
);

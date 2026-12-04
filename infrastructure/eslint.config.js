import js from "@eslint/js";
import { defineConfig } from "eslint/config";
import tseslint from "typescript-eslint";

const nameItFirst = "Name this value on its own line first.";
const nameTheCallback = "Pass a named function, not an anonymous one.";

const CALLBACK_EXCEPTIONS = [
  ":not([callee.name='test'])",
  ":not([callee.property.name='throws'])",
  ":not([callee.property.name='doesNotThrow'])",
].join("");

function restricted(selector, message) {
  return {
    selector,
    message,
  };
}

const restrictedSyntax = [
  restricted("CallExpression > CallExpression.arguments", nameItFirst),
  restricted("NewExpression > CallExpression.arguments", nameItFirst),
  restricted("CallExpression > ConditionalExpression.arguments", nameItFirst),
  restricted("CallExpression > AwaitExpression.arguments", nameItFirst),
  restricted("Property > AwaitExpression.value", nameItFirst),
  restricted(
    "CallExpression > TemplateLiteral.arguments[expressions.length>0]",
    nameItFirst,
  ),
  restricted(
    "NewExpression > TemplateLiteral.arguments[expressions.length>0]",
    nameItFirst,
  ),
  restricted(
    `CallExpression${CALLBACK_EXCEPTIONS} > ArrowFunctionExpression.arguments`,
    nameTheCallback,
  ),
  restricted(
    `CallExpression${CALLBACK_EXCEPTIONS} > FunctionExpression.arguments`,
    nameTheCallback,
  ),
  restricted(
    "NewExpression > ArrowFunctionExpression.arguments",
    nameTheCallback,
  ),
];

export default defineConfig(
  js.configs.recommended,
  tseslint.configs.recommended,
  {
    files: [
      "bin/**/*.ts",
      "lib/**/*.ts",
      "handlers/**/*.ts",
      "test/**/*.ts",
      "scripts/**/*.ts",
      "local/**/*.ts",
    ],
    rules: {
      curly: ["error", "all"],
      "max-lines": ["error", { max: 100 }],
      "max-statements-per-line": ["error", { max: 1 }],
      "no-ternary": "error",
      "no-multi-assign": "error",
      "object-curly-newline": [
        "error",
        {
          ObjectExpression: {
            minProperties: 2,
            consistent: true,
          },
          ObjectPattern: {
            consistent: true,
          },
        },
      ],
      "object-property-newline": "error",
      "no-restricted-syntax": ["error", ...restrictedSyntax],
    },
  },
);

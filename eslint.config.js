import globals from "globals";
import neostandard from "neostandard";

export default [
  {
    ignores: [
      ".kilo/**",
      "node_modules/**",
      "coverage/**",
      "playwright-report/**",
      "test-results/**",
      "web-ext-artifacts/**",
    ],
  },
  ...neostandard({
    env: ["browser"],
  }),
  {
    rules: {
      "@stylistic/brace-style": "off",
      "@stylistic/eol-last": "off",
      "@stylistic/indent": "off",
      "@stylistic/key-spacing": "off",
      "@stylistic/keyword-spacing": "off",
      "@stylistic/multiline-ternary": "off",
      "@stylistic/object-property-newline": "off",
      "@stylistic/quote-props": "off",
      "@stylistic/quotes": "off",
      "@stylistic/semi": "off",
      "@stylistic/spaced-comment": "off",
      "@stylistic/space-before-function-paren": ["error", {
        anonymous: "always",
        named: "never",
        asyncArrow: "always",
        catch: "always",
      }],
      "no-irregular-whitespace": ["error", { skipRegExps: true }],
      "no-unused-vars": ["error", { vars: "local", args: "none", caughtErrors: "none" }],
      "no-useless-escape": "off",
      "no-var": "off",
      "no-void": "off",
      "one-var": "off",
      "promise/param-names": "off",
    },
  },
  {
    languageOptions: {
      globals: {
        ...globals.browser,
        ...globals.webextensions,
        enDictionary: "writable",
        esDictionary: "writable",
        frDictionary: "writable",
        idDictionary: "writable",
        importScripts: "readonly",
        jaDictionary: "writable",
        koDictionary: "writable",
        languageManager: "writable",
        ptDictionary: "writable",
        ruDictionary: "writable",
        thDictionary: "writable",
        viDictionary: "writable",
      },
    },
  },
  {
    files: [
      "background.js",
      "main.js",
      "popup.js",
      "captions/**/*.js",
      "dom/**/*.js",
      "languages/**/*.js",
      "settings/**/*.js",
      "translation/**/*.js",
    ],
    languageOptions: {
      sourceType: "script",
    },
  },
  {
    files: ["languages/**/*.js"],
    rules: {
      "no-dupe-keys": "off",
    },
  },
  {
    files: ["captions/CaptionManager.js", "dom/DomTranslator.js"],
    rules: {
      "no-empty": "off",
    },
  },
  {
    files: ["translation/TranslationManager.js"],
    rules: {
      "no-control-regex": "off",
    },
  },
  {
    files: ["translation/engines/throttle.js"],
    rules: {
      "no-unmodified-loop-condition": "off",
    },
  },
  {
    files: ["*.config.js", "tests/**/*.js"],
    languageOptions: {
      globals: {
        ...globals.node,
      },
    },
  },
  {
    files: ["tests/**/*.js"],
    rules: {
      "no-new-func": "off",
      "no-empty-pattern": "off",
    },
  },
];

import { createContext, runInContext } from "node:vm";
import type { ExpressionEvaluator } from "@flowistry/core";

/** How long one `{{ … }}` may think before its node fails. Templates shape text; they do not work. */
const EXPRESSION_TIMEOUT_MS = 200;

/**
 * Runs a template slot in a sandbox of its own: no `require`, no `process`, no I/O, and its own
 * intrinsics, so nothing an expression touches can reach the worker's realm. Values arrive as
 * strings — the packed JSON and the earlier nodes' results included — and both are parsed by the
 * sandbox's own `JSON`, so every object an expression navigates was built inside the sandbox, never
 * a host object. The parsed values reach the expression as function parameters, which shadow the
 * raw text and keep one scope reusable across several slots.
 */
const LOOP_JSON_VARS = ["$item", "$items", "$results", "$state", "$value"] as const;

export const evaluateExpression: ExpressionEvaluator = (code, scope) => {
  const loopVars = LOOP_JSON_VARS.filter(name => Object.hasOwn(scope, name));
  const loopBindings = loopVars.length === 0 ? "" : `
    const __loopValue = (value) => {
      if (typeof value !== "string") return value;
      const text = value.trim();
      if ((text.startsWith("{") && text.endsWith("}")) || (text.startsWith("[") && text.endsWith("]"))) {
        try { return JSON.parse(text); } catch { return value; }
      }
      return value;
    };
    ${loopVars.map(name => `const ${name} = __loopValue(globalThis[${JSON.stringify(name)}]);`).join(" ")}
  `;
  return runInContext(
    `"use strict"; (function ($json, $) {${loopBindings} return (${code}); })(
       (() => { try { return JSON.parse($jsonText); } catch { return $jsonText; } })(),
       ((all) => (name) => {
         if (!Object.hasOwn(all, name)) throw new Error(\`No earlier node is named “\${name}”.\`);
         return all[name];
       })((() => { try { return JSON.parse($upstreamText); } catch { return {}; } })())
     )`,
    createContext(scope), { timeout: EXPRESSION_TIMEOUT_MS },
  );
};

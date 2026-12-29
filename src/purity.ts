import * as esprima from "npm:esprima";

const { parseScript } = esprima;

// deno-lint-ignore no-explicit-any
type AnyNode = Record<string, any>;

const FORBIDDEN_NAMES = new Set([
  "constructor",
  "prototype",
  "__proto__",
  "__defineGetter__",
  "__defineSetter__",
  "__lookupGetter__",
  "__lookupSetter__",
  "arguments",
  "caller",
  "callee",
  "eval",
  "Function",
  "AsyncFunction",
  "GeneratorFunction",
  "AsyncGeneratorFunction",
  "globalThis",
  "window",
  "self",
  "global",
  "this",
  "super",
  "Deno",
  "Bun",
  "process",
  "require",
  "module",
  "exports",
  "Buffer",
  "console",
  "fetch",
  "XMLHttpRequest",
  "WebSocket",
  "Worker",
  "SharedWorker",
  "ServiceWorker",
  "importScripts",
  "Reflect",
  "Proxy",
  "WebAssembly",
  "Atomics",
  "SharedArrayBuffer",
  "FinalizationRegistry",
  "WeakRef",
  "setTimeout",
  "setInterval",
  "setImmediate",
  "queueMicrotask",
  "clearTimeout",
  "clearInterval",
  "clearImmediate",
  "apply",
  "call",
  "bind",
  "stack",
]);

const ALLOWED_VALUE_GLOBALS = new Set([
  "undefined",
  "NaN",
  "Infinity",
  "parseInt",
  "parseFloat",
  "isNaN",
  "isFinite",
  "Number",
  "String",
  "Boolean",
  "encodeURIComponent",
  "decodeURIComponent",
]);

const ALLOWED_NAMESPACE_PROPS: Record<string, Set<string>> = {
  Math: new Set([
    "abs",
    "acos",
    "acosh",
    "asin",
    "asinh",
    "atan",
    "atan2",
    "atanh",
    "cbrt",
    "ceil",
    "clz32",
    "cos",
    "cosh",
    "exp",
    "expm1",
    "floor",
    "fround",
    "hypot",
    "imul",
    "log",
    "log10",
    "log1p",
    "log2",
    "max",
    "min",
    "pow",
    "round",
    "sign",
    "sin",
    "sinh",
    "sqrt",
    "tan",
    "tanh",
    "trunc",
    "E",
    "LN10",
    "LN2",
    "LOG10E",
    "LOG2E",
    "PI",
    "SQRT1_2",
    "SQRT2",
  ]),
  Number: new Set([
    "isFinite",
    "isInteger",
    "isNaN",
    "isSafeInteger",
    "parseFloat",
    "parseInt",
    "EPSILON",
    "MAX_SAFE_INTEGER",
    "MAX_VALUE",
    "MIN_SAFE_INTEGER",
    "MIN_VALUE",
    "NaN",
    "NEGATIVE_INFINITY",
    "POSITIVE_INFINITY",
  ]),
  String: new Set([
    "fromCharCode",
    "fromCodePoint",
  ]),
  Array: new Set([
    "isArray",
    "from",
    "of",
  ]),
  Object: new Set([
    "keys",
    "values",
    "entries",
    "fromEntries",
  ]),
  JSON: new Set([
    "stringify",
    "parse",
  ]),
};

const ALLOWED_CONSTRUCTORS = new Set([
  "Array",
  "Set",
  "Map",
  "RegExp",
]);

const ALLOWED_UNARY_OPS = new Set(["!", "+", "-", "~", "typeof", "void"]);

const ALLOWED_BINARY_OPS = new Set([
  "+",
  "-",
  "*",
  "/",
  "%",
  "**",
  "===",
  "!==",
  "==",
  "!=",
  "<",
  "<=",
  ">",
  ">=",
  "<<",
  ">>",
  ">>>",
  "&",
  "|",
  "^",
]);

const ALLOWED_LOGICAL_OPS = new Set(["&&", "||", "??"]);

const ALLOWED_ASSIGN_OPS = new Set([
  "=",
  "+=",
  "-=",
  "*=",
  "/=",
  "%=",
  "**=",
  "<<=",
  ">>=",
  ">>>=",
  "&=",
  "|=",
  "^=",
]);

const ALLOWED_UPDATE_OPS = new Set(["++", "--"]);

const SHADOWED_GLOBALS = [
  "globalThis",
  "window",
  "self",
  "global",
  "Deno",
  "Bun",
  "process",
  "require",
  "module",
  "exports",
  "Function",
  "eval",
  "fetch",
  "XMLHttpRequest",
  "WebSocket",
  "Worker",
  "SharedWorker",
  "ServiceWorker",
  "importScripts",
  "Reflect",
  "Proxy",
  "WebAssembly",
  "Atomics",
  "SharedArrayBuffer",
  "FinalizationRegistry",
  "WeakRef",
  "setTimeout",
  "setInterval",
  "setImmediate",
  "queueMicrotask",
  "clearTimeout",
  "clearInterval",
  "clearImmediate",
  "console",
  "Buffer",
] as const;

function isBound(name: string, scopes: Set<string>[]): boolean {
  for (let i = scopes.length - 1; i >= 0; i--) {
    if (scopes[i].has(name)) return true;
  }
  return false;
}

const SAFE_IDENT_RE = /^[A-Za-z_$][A-Za-z0-9_$]*$/;

function isSafeIdent(name: unknown): name is string {
  return (
    typeof name === "string" &&
    SAFE_IDENT_RE.test(name) &&
    !FORBIDDEN_NAMES.has(name)
  );
}

function isSafeName(name: unknown): name is string {
  return typeof name === "string" && name.length > 0 && !FORBIDDEN_NAMES.has(name);
}

function isNonNegativeIntLiteral(node: AnyNode | null | undefined): boolean {
  return (
    Boolean(node) &&
    node!.type === "Literal" &&
    typeof node!.value === "number" &&
    Number.isInteger(node!.value) &&
    node!.value >= 0
  );
}

function collectPatternBindings(
  pattern: AnyNode | null | undefined,
  targetScope: Set<string>,
  scopes: Set<string>[],
  rootParams: Set<string>,
): boolean {
  if (!pattern || typeof pattern !== "object") return false;
  switch (pattern.type) {
    case "Identifier":
      if (!isSafeIdent(pattern.name)) return false;
      targetScope.add(pattern.name);
      return true;
    case "ArrayPattern":
      return (
        Array.isArray(pattern.elements) &&
        pattern.elements.every((el: AnyNode | null) =>
          el === null || collectPatternBindings(el, targetScope, scopes, rootParams)
        )
      );
    case "ObjectPattern":
      if (!Array.isArray(pattern.properties)) return false;
      for (const prop of pattern.properties) {
        if (!prop) return false;
        if (prop.type === "RestElement") {
          if (!collectPatternBindings(prop.argument, targetScope, scopes, rootParams)) {
            return false;
          }
          continue;
        }
        if (prop.type !== "Property" || prop.computed) return false;
        const keyName =
          prop.key?.type === "Identifier"
            ? prop.key.name
            : prop.key?.type === "Literal"
            ? String(prop.key.value)
            : null;
        if (!isSafeName(keyName)) return false;
        if (!collectPatternBindings(prop.value, targetScope, scopes, rootParams)) {
          return false;
        }
      }
      return true;
    case "RestElement":
      return collectPatternBindings(pattern.argument, targetScope, scopes, rootParams);
    case "AssignmentPattern":
      return (
        validateExpr(pattern.right, scopes, rootParams) &&
        collectPatternBindings(pattern.left, targetScope, scopes, rootParams)
      );
    default:
      return false;
  }
}

function collectHoistedBindings(
  stmts: AnyNode[],
  targetScope: Set<string>,
): boolean {
  for (const stmt of stmts) {
    if (!stmt || typeof stmt !== "object") return false;
    if (stmt.type === "FunctionDeclaration") {
      if (!stmt.id || !isSafeIdent(stmt.id.name)) return false;
      targetScope.add(stmt.id.name);
    } else if (stmt.type === "VariableDeclaration" && stmt.kind === "var") {
      if (!Array.isArray(stmt.declarations)) return false;
      for (const decl of stmt.declarations) {
        if (!collectHoistedPatternNames(decl?.id, targetScope)) return false;
      }
    }
  }
  return true;
}

function collectHoistedPatternNames(
  pattern: AnyNode | null | undefined,
  targetScope: Set<string>,
): boolean {
  if (!pattern || typeof pattern !== "object") return false;
  switch (pattern.type) {
    case "Identifier":
      if (!isSafeIdent(pattern.name)) return false;
      targetScope.add(pattern.name);
      return true;
    case "ArrayPattern":
      return (
        Array.isArray(pattern.elements) &&
        pattern.elements.every((el: AnyNode | null) =>
          el === null || collectHoistedPatternNames(el, targetScope)
        )
      );
    case "ObjectPattern":
      return (
        Array.isArray(pattern.properties) &&
        pattern.properties.every((prop: AnyNode) => {
          if (!prop) return false;
          if (prop.type === "RestElement") {
            return collectHoistedPatternNames(prop.argument, targetScope);
          }
          if (prop.type !== "Property" || prop.computed) return false;
          const keyName =
            prop.key?.type === "Identifier"
              ? prop.key.name
              : prop.key?.type === "Literal"
              ? String(prop.key.value)
              : null;
          return isSafeName(keyName) && collectHoistedPatternNames(prop.value, targetScope);
        })
      );
    case "RestElement":
      return collectHoistedPatternNames(pattern.argument, targetScope);
    case "AssignmentPattern":
      return collectHoistedPatternNames(pattern.left, targetScope);
    default:
      return false;
  }
}

function getRootIdentifier(node: AnyNode | null | undefined): string | null {
  let cur = node;
  while (cur && cur.type === "MemberExpression") {
    cur = cur.object;
  }
  return cur?.type === "Identifier" ? cur.name : null;
}

function validateFunctionNode(
  fn: AnyNode,
  scopes: Set<string>[],
  rootParams: Set<string>,
  isRoot = false,
): boolean {
  if (fn.async || fn.generator) return false;
  const fnScope = new Set<string>();
  const nextScopes = [...scopes, fnScope];
  if (fn.id) {
    if (!isSafeIdent(fn.id.name)) return false;
    fnScope.add(fn.id.name);
  }
  if (!Array.isArray(fn.params)) return false;
  for (const param of fn.params) {
    if (isRoot && param?.type !== "Identifier") return false;
    if (!collectPatternBindings(param, fnScope, nextScopes, rootParams)) {
      return false;
    }
    if (isRoot && param?.type === "Identifier") {
      rootParams.add(param.name);
    }
  }
  if (fn.body?.type === "BlockStatement") {
    return validateBlockStatements(fn.body.body, nextScopes, rootParams);
  }
  if (fn.type === "ArrowFunctionExpression") {
    return validateExpr(fn.body, nextScopes, rootParams);
  }
  return false;
}

function validateBlockStatements(
  stmts: AnyNode[],
  scopes: Set<string>[],
  rootParams: Set<string>,
): boolean {
  if (!Array.isArray(stmts)) return false;
  const blockScope = new Set<string>();
  const nextScopes = [...scopes, blockScope];
  if (!collectHoistedBindings(stmts, blockScope)) return false;
  for (const stmt of stmts) {
    if (!validateStmt(stmt, nextScopes, rootParams)) return false;
  }
  return true;
}

function validateStmt(
  node: AnyNode | null | undefined,
  scopes: Set<string>[],
  rootParams: Set<string>,
): boolean {
  if (!node || typeof node !== "object") return false;
  switch (node.type) {
    case "BlockStatement":
      return validateBlockStatements(node.body, scopes, rootParams);
    case "EmptyStatement":
      return true;
    case "ExpressionStatement":
      return validateExpr(node.expression, scopes, rootParams);
    case "ReturnStatement":
      return node.argument === null || validateExpr(node.argument, scopes, rootParams);
    case "VariableDeclaration": {
      if (!["const", "let", "var"].includes(node.kind)) return false;
      if (!Array.isArray(node.declarations) || node.declarations.length === 0) return false;
      const currentScope = scopes[scopes.length - 1];
      for (const decl of node.declarations) {
        if (!decl || decl.type !== "VariableDeclarator") return false;
        if (decl.init !== null && !validateExpr(decl.init, scopes, rootParams)) {
          return false;
        }
        if (!collectPatternBindings(decl.id, currentScope, scopes, rootParams)) {
          return false;
        }
      }
      return true;
    }
    case "IfStatement":
      return (
        validateExpr(node.test, scopes, rootParams) &&
        validateStmt(node.consequent, scopes, rootParams) &&
        (node.alternate === null || validateStmt(node.alternate, scopes, rootParams))
      );
    case "ForStatement": {
      const loopScope = new Set<string>();
      const nextScopes = [...scopes, loopScope];
      if (node.init !== null) {
        if (node.init.type === "VariableDeclaration") {
          if (!validateStmt(node.init, nextScopes, rootParams)) return false;
        } else if (!validateExpr(node.init, nextScopes, rootParams)) {
          return false;
        }
      }
      if (node.test !== null && !validateExpr(node.test, nextScopes, rootParams)) {
        return false;
      }
      if (node.update !== null && !validateExpr(node.update, nextScopes, rootParams)) {
        return false;
      }
      return validateStmt(node.body, nextScopes, rootParams);
    }
    case "ForOfStatement": {
      if (node.await) return false;
      if (!validateExpr(node.right, scopes, rootParams)) return false;
      const loopScope = new Set<string>();
      const nextScopes = [...scopes, loopScope];
      if (node.left?.type === "VariableDeclaration") {
        if (
          !["const", "let", "var"].includes(node.left.kind) ||
          !Array.isArray(node.left.declarations) ||
          node.left.declarations.length !== 1 ||
          node.left.declarations[0].init !== null
        ) {
          return false;
        }
        if (
          !collectPatternBindings(
            node.left.declarations[0].id,
            loopScope,
            nextScopes,
            rootParams,
          )
        ) {
          return false;
        }
      } else if (node.left?.type === "Identifier") {
        if (
          !isSafeName(node.left.name) ||
          !isBound(node.left.name, scopes) ||
          rootParams.has(node.left.name)
        ) {
          return false;
        }
      } else {
        return false;
      }
      return validateStmt(node.body, nextScopes, rootParams);
    }
    case "WhileStatement":
    case "DoWhileStatement":
      return (
        validateExpr(node.test, scopes, rootParams) &&
        validateStmt(node.body, scopes, rootParams)
      );
    case "SwitchStatement": {
      if (!validateExpr(node.discriminant, scopes, rootParams)) return false;
      if (!Array.isArray(node.cases)) return false;
      const switchScope = new Set<string>();
      const nextScopes = [...scopes, switchScope];
      for (const c of node.cases) {
        if (!c || c.type !== "SwitchCase") return false;
        if (c.test !== null && !validateExpr(c.test, nextScopes, rootParams)) {
          return false;
        }
        if (!Array.isArray(c.consequent)) return false;
        for (const s of c.consequent) {
          if (!validateStmt(s, nextScopes, rootParams)) return false;
        }
      }
      return true;
    }
    case "BreakStatement":
    case "ContinueStatement":
      return node.label === null;
    case "FunctionDeclaration":
      return validateFunctionNode(node, scopes, rootParams, false);
    default:
      return false;
  }
}

function validateExpr(
  node: AnyNode | null | undefined,
  scopes: Set<string>[],
  rootParams: Set<string>,
): boolean {
  if (!node || typeof node !== "object") return false;
  switch (node.type) {
    case "Literal":
      return true;
    case "TemplateLiteral":
      return (
        Array.isArray(node.expressions) &&
        node.expressions.every((e: AnyNode) => validateExpr(e, scopes, rootParams))
      );
    case "Identifier":
      return (
        isSafeName(node.name) &&
        (isBound(node.name, scopes) || ALLOWED_VALUE_GLOBALS.has(node.name))
      );
    case "ArrayExpression":
      return (
        Array.isArray(node.elements) &&
        node.elements.every((el: AnyNode | null) => {
          if (el === null) return true;
          if (el.type === "SpreadElement") {
            return validateExpr(el.argument, scopes, rootParams);
          }
          return validateExpr(el, scopes, rootParams);
        })
      );
    case "ObjectExpression":
      if (!Array.isArray(node.properties)) return false;
      for (const prop of node.properties) {
        if (!prop) return false;
        if (prop.type === "SpreadElement" || prop.type === "ExperimentalSpreadProperty") {
          if (!validateExpr(prop.argument, scopes, rootParams)) return false;
          continue;
        }
        if (prop.type !== "Property" || prop.kind !== "init" || prop.computed) {
          return false;
        }
        const keyName =
          prop.key?.type === "Identifier"
            ? prop.key.name
            : prop.key?.type === "Literal"
            ? String(prop.key.value)
            : null;
        if (!isSafeName(keyName)) return false;
        if (!validateExpr(prop.value, scopes, rootParams)) return false;
      }
      return true;
    case "MemberExpression": {
      if (node.computed) {
        if (!isNonNegativeIntLiteral(node.property)) return false;
        return validateExpr(node.object, scopes, rootParams);
      }
      if (node.property?.type !== "Identifier" || !isSafeName(node.property.name)) {
        return false;
      }
      if (
        node.object?.type === "Identifier" &&
        !isBound(node.object.name, scopes) &&
        Object.hasOwn(ALLOWED_NAMESPACE_PROPS, node.object.name)
      ) {
        return ALLOWED_NAMESPACE_PROPS[node.object.name].has(node.property.name);
      }
      return validateExpr(node.object, scopes, rootParams);
    }
    case "CallExpression":
      if (!validateExpr(node.callee, scopes, rootParams)) return false;
      return (
        Array.isArray(node.arguments) &&
        node.arguments.every((arg: AnyNode) =>
          arg?.type === "SpreadElement"
            ? validateExpr(arg.argument, scopes, rootParams)
            : validateExpr(arg, scopes, rootParams)
        )
      );
    case "NewExpression":
      if (
        node.callee?.type !== "Identifier" ||
        isBound(node.callee.name, scopes) ||
        !ALLOWED_CONSTRUCTORS.has(node.callee.name)
      ) {
        return false;
      }
      return (
        Array.isArray(node.arguments) &&
        node.arguments.every((arg: AnyNode) =>
          arg?.type === "SpreadElement"
            ? validateExpr(arg.argument, scopes, rootParams)
            : validateExpr(arg, scopes, rootParams)
        )
      );
    case "UnaryExpression":
      return (
        ALLOWED_UNARY_OPS.has(node.operator) &&
        validateExpr(node.argument, scopes, rootParams)
      );
    case "BinaryExpression":
      return (
        ALLOWED_BINARY_OPS.has(node.operator) &&
        validateExpr(node.left, scopes, rootParams) &&
        validateExpr(node.right, scopes, rootParams)
      );
    case "LogicalExpression":
      return (
        ALLOWED_LOGICAL_OPS.has(node.operator) &&
        validateExpr(node.left, scopes, rootParams) &&
        validateExpr(node.right, scopes, rootParams)
      );
    case "ConditionalExpression":
      return (
        validateExpr(node.test, scopes, rootParams) &&
        validateExpr(node.consequent, scopes, rootParams) &&
        validateExpr(node.alternate, scopes, rootParams)
      );
    case "SequenceExpression":
      return (
        Array.isArray(node.expressions) &&
        node.expressions.every((e: AnyNode) => validateExpr(e, scopes, rootParams))
      );
    case "AssignmentExpression": {
      if (!ALLOWED_ASSIGN_OPS.has(node.operator)) return false;
      if (node.left?.type === "Identifier") {
        if (
          !isSafeName(node.left.name) ||
          !isBound(node.left.name, scopes) ||
          rootParams.has(node.left.name)
        ) {
          return false;
        }
      } else if (node.left?.type === "MemberExpression") {
        const rootId = getRootIdentifier(node.left.object);
        if (
          !rootId ||
          !isSafeName(rootId) ||
          !isBound(rootId, scopes) ||
          rootParams.has(rootId)
        ) {
          return false;
        }
        if (!validateExpr(node.left, scopes, rootParams)) return false;
      } else {
        return false;
      }
      return validateExpr(node.right, scopes, rootParams);
    }
    case "UpdateExpression":
      return (
        ALLOWED_UPDATE_OPS.has(node.operator) &&
        node.argument?.type === "Identifier" &&
        isSafeName(node.argument.name) &&
        isBound(node.argument.name, scopes) &&
        !rootParams.has(node.argument.name)
      );
    case "ArrowFunctionExpression":
    case "FunctionExpression":
      return validateFunctionNode(node, scopes, rootParams, false);
    default:
      return false;
  }
}

interface ExtractedPureFunction {
  fnName: string;
  paramNames: string[];
  bodyCode: string;
}

function extractPureFunction(code: string): ExtractedPureFunction | null {
  if (typeof code !== "string" || code.trim().length === 0) return null;
  let ast: AnyNode;
  try {
    ast = parseScript(code, { range: true, comment: true }) as AnyNode;
  } catch {
    return null;
  }
  if (ast.type !== "Program" || !Array.isArray(ast.body) || ast.body.length !== 1) {
    return null;
  }
  if (Array.isArray(ast.comments)) {
    for (const c of ast.comments) {
      if (!c?.range) return null;
      const raw = code.slice(c.range[0], c.range[1]);
      if (!raw.startsWith("//") && !raw.startsWith("/*")) return null;
    }
  }

  const stmt = ast.body[0];
  let fn: AnyNode | null = null;
  let fnName = "f";
  const topScope = new Set<string>();

  if (stmt.type === "FunctionDeclaration") {
    if (!stmt.id || !isSafeIdent(stmt.id.name)) return null;
    fnName = stmt.id.name;
    topScope.add(fnName);
    fn = stmt;
  } else if (
    stmt.type === "VariableDeclaration" &&
    Array.isArray(stmt.declarations) &&
    stmt.declarations.length === 1
  ) {
    const decl = stmt.declarations[0];
    if (
      decl?.type === "VariableDeclarator" &&
      decl.id?.type === "Identifier" &&
      isSafeIdent(decl.id.name) &&
      (decl.init?.type === "ArrowFunctionExpression" ||
        decl.init?.type === "FunctionExpression")
    ) {
      fnName = decl.id.name;
      topScope.add(fnName);
      fn = decl.init;
    }
  }

  if (!fn) return null;

  const rootParams = new Set<string>();
  if (!validateFunctionNode(fn, [topScope], rootParams, true)) {
    return null;
  }

  const paramNames: string[] = fn.params.map((p: AnyNode) => p.name);
  const range: [number, number] | undefined = fn.body?.range;
  if (!range || range.length !== 2) return null;

  let bodyCode: string;
  if (fn.body.type === "BlockStatement") {
    if (code[range[0]] !== "{" || code[range[1] - 1] !== "}") return null;
    bodyCode = code.slice(range[0] + 1, range[1] - 1);
  } else {
    bodyCode = `return (${code.slice(range[0], range[1])});`;
  }

  return { fnName, paramNames, bodyCode };
}

export const isPureFunction = (code: string): boolean =>
  extractPureFunction(code) !== null;

export const functionBody = (code: string): string => {
  const extracted = extractPureFunction(code);
  if (!extracted) {
    throw new Error("Code is not a valid pure function");
  }
  return extracted.bodyCode;
};

export const compilePureFunction = <Input, Output>(
  code: string,
): (input: Input) => Output => {
  const extracted = extractPureFunction(code);
  if (!extracted || extracted.paramNames.length !== 1) {
    throw new Error("Code is not a valid unary pure function");
  }
  const [paramName] = extracted.paramNames;
  const factory = new Function(
    ...SHADOWED_GLOBALS,
    `return function ${extracted.fnName}(${paramName}) {\n"use strict";\n${extracted.bodyCode}\n};`,
  );
  return factory() as (input: Input) => Output;
};

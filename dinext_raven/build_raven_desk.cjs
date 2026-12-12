// Copyright (c) 2026, Dinext and contributors
// For license information, please see license.txt

const { readFile } = require("node:fs/promises");
const { createRequire } = require("node:module");
const { resolve } = require("node:path");

const [, , frappeRoot, ravenRoot] = process.argv;
const frappeRequire = createRequire(resolve(frappeRoot, "package.json"));
const { parse } = frappeRequire("@babel/parser");
const { build } = frappeRequire("esbuild");

function* nodes(value) {
  if (Array.isArray(value)) {
    for (const item of value) yield* nodes(item);
  } else if (
    value &&
    typeof value === "object" &&
    typeof value.type === "string"
  ) {
    yield value;
    for (const child of Object.values(value)) yield* nodes(child);
  }
}

function configures(node, name) {
  return (
    node?.type === "CallExpression" &&
    node.callee.type === "MemberExpression" &&
    !node.callee.computed &&
    node.callee.object.type === "Identifier" &&
    node.callee.object.name === name &&
    node.callee.property.name === "configure"
  );
}

function adjustRenderer(source) {
  const code = parse(source, { sourceType: "module", plugins: ["jsx"] });
  const defaults = new Map(
    code.program.body
      .filter((node) => node.type === "ImportDeclaration")
      .map((node) => [
        node.source.value,
        node.specifiers.find(
          (specifier) => specifier.type === "ImportDefaultSpecifier"
        )?.local.name,
      ])
  );
  const starterKit = defaults.get("@tiptap/starter-kit");
  const link = defaults.get("@tiptap/extension-link");
  const underline = defaults.get("@tiptap/extension-underline");
  const unexpectedInput = new Error(
    "Unsupported Tiptap extensions in the installed Raven Desk renderer"
  );
  if (!starterKit || !link || !underline) throw unexpectedInput;

  const arrays = [...nodes(code)].filter(
    (node) =>
      node.type === "ArrayExpression" &&
      node.elements.some((item) => configures(item, starterKit))
  );
  if (arrays.length !== 1) throw unexpectedInput;
  const { elements } = arrays[0];
  const config = elements.filter((item) => configures(item, starterKit));
  const counts = (name) =>
    elements.filter(
      (item) =>
        (item?.type === "Identifier" && item.name === name) ||
        configures(item, name)
    ).length;
  if (
    config.length !== 1 ||
    counts(link) !== 1 ||
    counts(underline) !== 1 ||
    elements.some((item) => item?.type === "SpreadElement")
  ) {
    throw unexpectedInput;
  }

  const [options] = config[0].arguments;
  if (
    config[0].arguments.length !== 1 ||
    options.type !== "ObjectExpression" ||
    options.properties.some(
      (property) => property.type !== "ObjectProperty" || property.computed
    )
  ) {
    throw unexpectedInput;
  }

  const additions = [];
  for (const mark of ["link", "underline"]) {
    const existing = options.properties.filter(
      ({ key }) => (key.type === "Identifier" ? key.name : key.value) === mark
    );
    if (existing.length === 0) {
      additions.push(`${mark}: false`);
    } else if (
      existing.length !== 1 ||
      existing[0].value.type !== "BooleanLiteral" ||
      existing[0].value.value !== false
    ) {
      throw unexpectedInput;
    }
  }
  if (!additions.length) return source;
  const insertion =
    additions.join(", ") + (options.properties.length ? "," : "");
  return (
    source.slice(0, options.start + 1) +
    insertion +
    source.slice(options.start + 1)
  );
}

async function buildDesk() {
  const desk = resolve(ravenRoot, "raven/public/js/raven_chat");
  const renderer = resolve(
    desk,
    "components/layout/Chat/MessageRenderer/renderers/TiptapRenderer.jsx"
  );
  let rendererLoaded = false;
  const result = await build({
    entryPoints: [resolve(desk, "raven_chat.bundle.jsx")],
    absWorkingDir: resolve(ravenRoot),
    nodePaths: [resolve(frappeRoot, "node_modules")],
    target: "es2017",
    bundle: true,
    minify: true,
    write: false,
    logLevel: "silent",
    plugins: [
      {
        name: "raven-desk-tiptap",
        setup(build) {
          build.onLoad(
            { filter: /[\\/]TiptapRenderer\.jsx$/ },
            async (args) => {
              if (args.path !== renderer) return;
              const contents = adjustRenderer(
                await readFile(args.path, "utf8")
              );
              rendererLoaded = true;
              return {
                contents,
                loader: "jsx",
                resolveDir: resolve(renderer, ".."),
              };
            }
          );
        },
      },
    ],
  });
  if (!rendererLoaded || result.outputFiles.length !== 1) {
    throw new Error(
      "The installed Raven Desk entry no longer loads the expected renderer"
    );
  }
  process.stdout.write(result.outputFiles[0].contents);
}

buildDesk().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});

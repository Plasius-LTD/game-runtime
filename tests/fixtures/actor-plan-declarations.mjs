import assert from "node:assert/strict";
import { resolve } from "node:path";
import { generateDtsBundle } from "dts-bundle-generator";
import ts from "typescript";

// This is build-time declaration qualification, not game execution. Run the
// compiler once in a fresh process, independent of runtime coverage profiling.
// Both module modes share one strict type-check graph and the same assertions.
const [declarations] = generateDtsBundle([
  { filePath: "src/actor-plans.ts", libraries: { inlinedLibraries: ["@plasius/ai"] }, output: { exportReferencedTypes: false } },
], { preferredConfigPath: "tsconfig.json" });
assert.equal(typeof declarations, "string");
assert.doesNotMatch(declarations, /from\s+["']@plasius\/ai/);

const virtual = new Map(), roots = [];
for (const [extension, targetExtension] of [["mts", "d.ts"], ["cts", "d.cts"]]) {
  const consumer = resolve(`tests/.actor-plan-consumer.${extension}`);
  const target = resolve(`tests/.actor-plan.generated.${targetExtension}`);
  const source = `import{revalidatePreparedActorPlan,type ActorPlanBinding}from'./.actor-plan.generated.${extension === "cts" ? "cjs" : "js"}';declare const binding:ActorPlanBinding;const world:string=binding.worldId;void world;void revalidatePreparedActorPlan;`;
  roots.push(consumer);
  virtual.set(consumer, source);
  virtual.set(target, declarations);
}
const options = {
  target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.NodeNext,
  moduleResolution: ts.ModuleResolutionKind.NodeNext, strict: true, noEmit: true,
  types: [], skipLibCheck: false, lib: ["lib.es2022.d.ts", "lib.dom.d.ts"],
};
const host = ts.createCompilerHost(options);
const read = host.readFile, exists = host.fileExists, getSource = host.getSourceFile;
host.readFile = path => virtual.get(path) ?? read(path);
host.fileExists = path => virtual.has(path) || exists(path);
host.getSourceFile = (path, version, onError, create) => virtual.has(path)
  ? ts.createSourceFile(path, virtual.get(path), version, true)
  : getSource(path, version, onError, create);
const program = ts.createProgram(roots, options, host);
const diagnostics = ts.getPreEmitDiagnostics(program).map(item => ts.flattenDiagnosticMessageText(item.messageText, "\n"));
assert.deepEqual(diagnostics, []);
const external = program.getSourceFiles().map(item => item.fileName).filter(path => /node_modules\/(?:@types\/(?:react|node)|@plasius\/ai)\//.test(path));
assert.deepEqual(external, []);
for (const root of roots) assert.ok(program.getSourceFile(root));
console.log(JSON.stringify({ formats: ["esm", "cjs"], diagnostics: 0, externalSources: 0 }));

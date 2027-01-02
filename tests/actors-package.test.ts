import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, copyFileSync, cpSync, symlinkSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { expect, it } from "vitest";

it("qualifies the packed actor entry in two host worlds through ESM, CJS, declarations and a browser bundle", () => {
  const require = createRequire(import.meta.url), temporary = mkdtempSync(join(tmpdir(), "actor-package-"));
  const run = (cmd: string, args: string[], cwd = process.cwd()) => execFileSync(cmd, args, { cwd, encoding: "utf8", timeout: 60_000, env: { PATH: process.env.PATH, TMPDIR: process.env.TMPDIR ?? tmpdir(), LANG: "C" }, stdio: ["ignore", "pipe", "pipe"] });
  try {
    const stage = join(temporary, "stage");mkdirSync(stage);
    for (const file of ["package.json", "tsconfig.json", "LICENSE", "README.md"]) copyFileSync(file, join(stage, file));
    for (const directory of ["src", "scripts"]) cpSync(directory, join(stage, directory), { recursive: true });
    symlinkSync(resolve("node_modules"), join(stage, "node_modules"), "dir");
    run(process.execPath, ["scripts/build-package.mjs"], stage);
    const packed = JSON.parse(run("npm", ["pack", "--json", "--ignore-scripts", "--pack-destination", temporary], stage));
    const consumer = join(temporary, "consumer");mkdirSync(consumer);writeFileSync(join(consumer, "package.json"), JSON.stringify({ private: true, type: "module" }));
    run("npm", ["install", "--ignore-scripts", "--no-audit", "--no-fund", "--no-package-lock", join(temporary, packed[0].filename)], consumer);
    copyFileSync("tests/fixtures/packed-actors.mjs", join(consumer, "packed-actors.mjs"));
    run(process.execPath, ["packed-actors.mjs", "esm"], consumer);
    run(process.execPath, ["packed-actors.mjs", "cjs"], consumer);
    copyFileSync("tests/fixtures/packed-navigation.mjs", join(consumer, "packed-navigation.mjs"));
    run(process.execPath, ["packed-navigation.mjs", "esm"], consumer);
    run(process.execPath, ["packed-navigation.mjs", "cjs"], consumer);
    for (const extension of ["mts", "cts"]) writeFileSync(join(consumer, `navigation-types.${extension}`), "import {selectLocalNavigation,revalidateLocalNavigation,type LocalNavigationRequest,type LocalNavigationResult} from '@plasius/game-runtime';const r:LocalNavigationRequest|undefined=undefined;const p:LocalNavigationResult=selectLocalNavigation(r);void revalidateLocalNavigation(r,p);");
    const optionalTypes = "import * as knowledge from '@plasius/game-runtime/actors/knowledge';import * as plans from '@plasius/game-runtime/actors/plans';type Memory=ReturnType<typeof knowledge.createActorMemoryPage>;type Concepts=ReturnType<typeof knowledge.createActorConceptPage>;type Behaviour=ReturnType<typeof knowledge.createActorBehaviourPage>;type Plan=ReturnType<typeof plans.parseActorPlanBinding>;const pages:[Memory,Concepts,Behaviour,Plan]|undefined=undefined;void pages;void plans.prepareActorPlanBinding;void plans.revalidatePreparedActorPlan;\n";
    for (const extension of ["mts", "cts"]) writeFileSync(join(consumer, `types.${extension}`), "import {createPersistentActor,createActorPorts,selectDailyNpcActivities,prepareDailyNpcActivity,type DailyNpcScheduleRequest} from '@plasius/game-runtime/actors';const p=createActorPorts<string>();void p;const schedule:DailyNpcScheduleRequest|undefined=undefined;void schedule;void selectDailyNpcActivities;void prepareDailyNpcActivity;const a:ReturnType<typeof createPersistentActor>|undefined=undefined;void a;\n// @ts-expect-error Internal lifecycle authority is not public.\ncreatePersistentActor({} as never).transferAuthority;\n// @ts-expect-error World receipt retirement is not public.\ncreatePersistentActor({} as never).retire;\n// @ts-expect-error Raw hydration cannot bypass current Control authority.\ncreatePersistentActor({} as never).load;");
    for (const extension of ["mts", "cts"]) writeFileSync(join(consumer, `optional-types.${extension}`), optionalTypes);
    writeFileSync(join(consumer, "tsconfig.json"), JSON.stringify({ compilerOptions: { strict: true, noEmit: true, module: "NodeNext", moduleResolution: "NodeNext", target: "ES2022", lib: ["ES2022", "DOM"], types: [], skipLibCheck: false }, files: ["types.mts", "types.cts", "optional-types.mts", "optional-types.cts", "navigation-types.mts", "navigation-types.cts"] }));
    run(process.execPath, [require.resolve("typescript/lib/tsc.js"), "--project", "tsconfig.json"], consumer);
    const { buildSync } = require("esbuild"), bundle = buildSync({ stdin: { contents: "export{selectLocalNavigation,revalidateLocalNavigation}from'@plasius/game-runtime';export {createPersistentActor,restorePersistentActor,selectDailyNpcActivities,prepareDailyNpcActivity} from '@plasius/game-runtime/actors';export{createActorMemoryPage}from'@plasius/game-runtime/actors/knowledge';export{parseActorPlanBinding,revalidatePreparedActorPlan}from'@plasius/game-runtime/actors/plans';", resolveDir: consumer }, bundle: true, platform: "browser", write: false, format: "esm" });
    expect(bundle.outputFiles[0].text).not.toMatch(/node:|OPENAI_API_KEY|@azure/);
    for (const entry of ["@plasius/game-runtime", "@plasius/game-runtime/saves", "@plasius/game-runtime/browser", "@plasius/game-runtime/browser-recovery"]) {
      run(process.execPath, ["--input-type=module", "-e", `if(!Object.keys(await import(${JSON.stringify(entry)})).length)throw Error('legacy exports');`], consumer);
      run(process.execPath, ["-e", `if(!Object.keys(require(${JSON.stringify(entry)})).length)throw Error('legacy exports');`], consumer);
    }
  } finally { rmSync(temporary, { recursive: true, force: true }); }
}, 90_000);

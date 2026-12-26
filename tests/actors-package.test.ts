import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, copyFileSync, cpSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { expect, it } from "vitest";

it("qualifies the packed actor entry in two host worlds through ESM, CJS, declarations and a browser bundle", () => {
  const require = createRequire(import.meta.url), temporary = mkdtempSync(join(tmpdir(), "actor-package-"));
  const run = (cmd: string, args: string[], cwd = process.cwd()) => execFileSync(cmd, args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  try {
    const stage = join(temporary, "stage");mkdirSync(stage);
    for (const file of ["package.json", "tsconfig.json", "LICENSE", "README.md"]) copyFileSync(file, join(stage, file));
    for (const directory of ["src", "scripts"]) cpSync(directory, join(stage, directory), { recursive: true });
    symlinkSync(resolve("node_modules"), join(stage, "node_modules"), "dir");
    run(process.execPath, ["scripts/build-package.mjs"], stage);
    const packed = JSON.parse(run("npm", ["pack", "--json", "--ignore-scripts", "--pack-destination", temporary], stage));
    const consumer = join(temporary, "consumer");mkdirSync(consumer);writeFileSync(join(consumer, "package.json"), JSON.stringify({ private: true, type: "module" }));
    run("npm", ["install", "--ignore-scripts", "--no-audit", "--no-fund", "--no-package-lock", join(temporary, packed[0].filename)], consumer);
    const exercise = `
      for(const world of ['island','station']){
        const target={embodimentId:'body',contextId:world};
        const options={actorId:'traveller',worldId:world,rulesVersion:'v1',continuityRef:'source',authority:{providerId:'provider',kind:'player',epoch:1},embodiments:[{id:'body',kind:'physical'},{id:'signal',kind:'nonphysical'}],contexts:[world,'dream'],bindings:[target,{embodimentId:'signal',contextId:'dream'}],initialFocus:target,queueLimit:4};
        const actor=api.createPersistentActor(options),v=actor.view();
        const input={type:'actorCommand',version:'1.0.0',commandId:'first',actorId:v.actorId,providerId:v.providerId,authorityEpoch:v.authorityEpoch,focusEpoch:v.focusEpoch,expectedRevision:v.revision,...target,kind:'direct-action',intent:'inspect'};
        if(actor.submit(input).status!=='accepted')throw Error('admission');
        const snapshot=JSON.parse(JSON.stringify(actor.snapshot()));
        const restored=api.restorePersistentActor({...options,authority:{...options.authority,epoch:2}},snapshot);
        if(restored.snapshot().pending.length!==1||restored.submit(input).status!=='stale-authority')throw Error('restore fence');
        if(restored.settle(1,restored.view().revision,'committed').status!=='stale-authority')throw Error('stale commit');
        if(restored.settle(1,restored.view().revision,'cancelled').status!=='settled')throw Error('cancellation');
        const ports=api.createActorPorts({timeoutMs:100,maxActive:1});ports.attach('analyst','known');
        const result=await ports.call('analyst',p=>p);if(result.status!=='available'||result.value!=='known')throw Error('service');
      }
    `;
    run(process.execPath, ["--input-type=module", "-e", `const api=await import('@plasius/game-runtime/actors');${exercise}`], consumer);
    run(process.execPath, ["-e", `const api=require('@plasius/game-runtime/actors');(async()=>{${exercise}})().catch(e=>{console.error(e);process.exit(1)});`], consumer);
    for (const extension of ["mts", "cts"]) writeFileSync(join(consumer, `types.${extension}`), "import {createPersistentActor,createActorPorts} from '@plasius/game-runtime/actors';const p=createActorPorts<string>();void p;const a:ReturnType<typeof createPersistentActor>|undefined=undefined;void a;");
    run(process.execPath, [require.resolve("typescript/lib/tsc.js"), "--noEmit", "--strict", "--skipLibCheck", "--ignoreConfig", "--module", "NodeNext", "--target", "ES2022", "types.mts", "types.cts"], consumer);
    const { buildSync } = require("esbuild"), bundle = buildSync({ stdin: { contents: "export {createPersistentActor,restorePersistentActor} from '@plasius/game-runtime/actors';", resolveDir: consumer }, bundle: true, platform: "browser", write: false, format: "esm" });
    expect(bundle.outputFiles[0].text).not.toMatch(/node:|OPENAI_API_KEY|@azure/);
    for (const entry of ["@plasius/game-runtime", "@plasius/game-runtime/saves", "@plasius/game-runtime/browser", "@plasius/game-runtime/browser-recovery"]) {
      run(process.execPath, ["--input-type=module", "-e", `if(!Object.keys(await import(${JSON.stringify(entry)})).length)throw Error('legacy exports');`], consumer);
      run(process.execPath, ["-e", `if(!Object.keys(require(${JSON.stringify(entry)})).length)throw Error('legacy exports');`], consumer);
    }
  } finally { rmSync(temporary, { recursive: true, force: true }); }
}, 90_000);

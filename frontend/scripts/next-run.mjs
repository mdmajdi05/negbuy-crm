import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import path from "node:path";

const require = createRequire(import.meta.url);
const mode = process.argv[2] ?? "dev";
const extraArgs = process.argv.slice(3);

function canLoadNativeSwc() {
  if (process.platform !== "win32") return true;
  try {
    require("@next/swc-win32-x64-msvc");
    return true;
  } catch {
    return false;
  }
}

const useWasm = !canLoadNativeSwc();
const env = { ...process.env };
const args = [mode];

if (useWasm) {
  const wasmPkgDir = path.dirname(require.resolve("@next/swc-wasm-nodejs/package.json"));
  env.NEXT_TEST_WASM = "1";
  env.NEXT_TEST_WASM_DIR = wasmPkgDir;
  if (mode === "dev" || mode === "build") {
    args.push("--webpack");
  }
} else if (mode === "dev") {
  args.push("--turbopack");
}

args.push(...extraArgs);

const nextBin = require.resolve("next/dist/bin/next");
const child = spawn(process.execPath, [nextBin, ...args], {
  stdio: "inherit",
  env,
});

child.on("exit", (code, signal) => {
  if (signal) process.kill(process.pid, signal);
  process.exit(code ?? 0);
});

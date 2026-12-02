import { spawn } from "node:child_process";
import { mkdtemp, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs } from "node:util";

import {
  connectRenderer, findImportBindings, findPlasticityWindow, launchPlasticity,
  OBJECT_GROUP, PLASTICITY_VERSION,
} from "./connect.mjs";
import { createFastenerHost } from "./host.mjs";
import { mountFastenerPanel } from "./panel.mjs";

const project = fileURLToPath(new URL("../", import.meta.url));

function worker(python, args, parameters, signal) {
  return new Promise((complete, reject) => {
    const child = spawn(python, ["-m", "pl_fasteners.plasticity_worker", ...args], {
      cwd: project, env: { ...process.env, PYTHONIOENCODING: "utf-8" },
      stdio: ["pipe", "pipe", "pipe"], windowsHide: true, signal,
    });
    let stdout = "";
    let stderr = "";
    let failure;
    child.stdout.setEncoding("utf8").on("data", (data) => { stdout += data; });
    child.stderr.setEncoding("utf8").on("data", (data) => { stderr += data; });
    child.once("error", (error) => { failure = error; });
    child.stdin.on("error", () => {}); // Child exit is reported by close.
    child.once("close", (code) => {
      if (failure) { reject(failure); return; }
      if (code !== 0) { reject(new Error(stderr.trim() || "几何生成进程未完成。")); return; }
      try { complete(JSON.parse(stdout.trim().split("\n").at(-1))); }
      catch { reject(new Error("无法读取紧固件生成器的结果。")); }
    });
    child.stdin.end(parameters === undefined ? "" : JSON.stringify(parameters));
  });
}

function resultOf(reply) {
  if (reply.exceptionDetails) {
    const detail = reply.exceptionDetails.exception?.description ?? reply.exceptionDetails.text;
    throw new Error(detail?.split("\n")[0]?.replace(/^Error: /, "") || "Plasticity 窗口操作失败。");
  }
  return reply.result;
}

async function openCommand(renderer, catalog) {
  const { editor, imports } = await findImportBindings(renderer);
  const reply = await renderer.send("Runtime.callFunctionOn", {
    objectId: editor, objectGroup: OBJECT_GROUP,
    functionDeclaration: `function (ImportCommand, ExchangeImportFactory, catalog) {
      return (${createFastenerHost.toString()})(this, ImportCommand, ExchangeImportFactory,
        catalog, ${mountFastenerPanel.toString()});
    }`,
    arguments: [...imports.map((objectId) => ({ objectId })), { value: catalog }],
  });
  const command = resultOf(reply)?.objectId;
  if (!command) throw new Error("无法在 Plasticity 窗口加载紧固件命令。");
  return async (method, args = [], timeout = 10000) => {
    const response = await renderer.send("Runtime.callFunctionOn", {
      objectId: command, objectGroup: OBJECT_GROUP,
      functionDeclaration: "function (method, args) { return this[method](...args); }",
      arguments: [{ value: method }, { value: args }], awaitPromise: true, returnByValue: true,
    }, timeout);
    return resultOf(response)?.value;
  };
}

export async function runInWindow(renderer, python, signal) {
  const catalog = await worker(python, ["catalog"], undefined, signal);
  if (!catalog?.["socket-cap"]?.sizes?.includes("M6")) throw new Error("未读取到有效的紧固件规格。");
  const invoke = await openCommand(renderer, catalog);
  const dispose = async () => { await invoke("dispose", [], 2500).catch(() => {}); };
  const stop = () => { void dispose(); };
  signal.addEventListener("abort", stop, { once: true });
  console.log("已加载紧固件命令。请在 Plasticity 建模窗口右下角使用。");
  try {
    while (!signal.aborted) {
      const request = await invoke("nextRequest", [], 0);
      if (!request || signal.aborted) break;
      try {
        const directory = await mkdtemp(join(tmpdir(), "pl-mspd-fasteners-"));
        try {
          const result = await worker(python, ["generate", directory], request, signal);
          if (signal.aborted) break;
          if (typeof result?.filename !== "string" || !/^[a-z0-9_.+-]+\.step$/i.test(result.filename)) {
            throw new Error("生成器没有返回有效的临时 STEP 文件。");
          }
          const file = join(directory, result.filename);
          if (!(await stat(file)).isFile()) throw new Error("未生成可追加的 STEP 文件。");
          if (!signal.aborted) await invoke("appendStep", [file], 0);
        } finally {
          await rm(directory, { recursive: true, force: true, maxRetries: 3 }).catch((error) => {
            console.error(`清理临时文件失败 ${error.message}`);
          });
        }
      } catch (error) {
        if (signal.aborted) break;
        const message = error.message;
        await invoke("failed", [message]);
      }
    }
  } finally {
    signal.removeEventListener("abort", stop);
    await dispose();
    await renderer.send("Runtime.releaseObjectGroup", { objectGroup: OBJECT_GROUP }, 2500).catch(() => {});
  }
}

async function main() {
  const { values } = parseArgs({ options: {
    mcp: { type: "string" }, exe: { type: "string" }, target: { type: "string" },
    python: { type: "string" }, help: { type: "boolean", short: "h" },
  } });
  if (values.help) {
    console.log("Start-Fasteners-In-Plasticity.cmd [--mcp <dist\\index.js>] [--exe <Plasticity.exe>] [--target <窗口 ID>]");
    return;
  }
  if (process.platform !== "win32") throw new Error(`该插件面向 Windows 上的 Plasticity ${PLASTICITY_VERSION}。`);
  if (values.exe && !values.mcp) throw new Error("--exe 需与 --mcp 一起使用。");
  if (values.mcp) await launchPlasticity(values.mcp, values.exe);
  const renderer = await connectRenderer(await findPlasticityWindow(values.target));
  const python = values.python ? resolve(values.python) : join(project, ".venv", "Scripts", "python.exe");
  const termination = new AbortController();
  const stop = () => termination.abort();
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
  renderer.closed.then(stop);
  try {
    await runInWindow(renderer, python, termination.signal);
  } catch (error) {
    if (!termination.signal.aborted) throw error;
  } finally {
    renderer.close();
    process.removeListener("SIGINT", stop);
    process.removeListener("SIGTERM", stop);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}

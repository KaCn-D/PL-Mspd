import { spawn } from "node:child_process";
import { access } from "node:fs/promises";
import { resolve } from "node:path";
import { createInterface } from "node:readline";
import { setTimeout as delay } from "node:timers/promises";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";

import { createGeometry } from "./src/geometry.mjs";
import { createNativeHost } from "./src/host.mjs";
import { mountPanel } from "./src/panel.mjs";

const VERSION = "26.1.3";
const PORT = 9223;
const OBJECT_GROUP = "pl-mspd-assembly";
const REQUIRED_BINDINGS = ["MoveItemAndEmptyFactory", "RotateItemAndEmptyFactory", "Quaternion"];

function requestChannel(write) {
  let sequence = 0;
  const pending = new Map();
  return {
    ask(data, timeout = 10000) {
      const id = ++sequence;
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          pending.delete(id);
          reject(new Error(`${data.method} 请求超时。`));
        }, timeout);
        pending.set(id, { resolve, reject, timer });
        try {
          write({ id, ...data });
        } catch (error) {
          pending.delete(id);
          clearTimeout(timer);
          reject(error);
        }
      });
    },
    receive(data) {
      let message;
      try { message = JSON.parse(data); }
      catch { return; }
      const request = pending.get(message.id);
      if (!request) return;
      pending.delete(message.id);
      clearTimeout(request.timer);
      if (message.error) request.reject(new Error(message.error.message));
      else request.resolve(message.result);
    },
    close(error) {
      for (const request of pending.values()) {
        clearTimeout(request.timer);
        request.reject(error);
      }
      pending.clear();
    },
  };
}

async function launchWithBridge(entry, executable) {
  const path = resolve(entry);
  await access(path);
  const child = spawn(process.execPath, [path], { stdio: ["pipe", "pipe", "inherit"], windowsHide: true });
  const rpc = requestChannel((data) => child.stdin.write(JSON.stringify({ jsonrpc: "2.0", ...data }) + "\n"));
  const lines = createInterface({ input: child.stdout });
  lines.on("line", rpc.receive);
  child.on("error", rpc.close);
  child.stdin.on("error", rpc.close);
  child.on("exit", () => rpc.close(new Error("PlasticityMCP 已退出。")));
  try {
    await rpc.ask({ method: "initialize", params: { protocolVersion: "2024-11-05", capabilities: {},
      clientInfo: { name: "pl-mspd-assembly", version: "0.1.0" } } });
    child.stdin.write(JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }) + "\n");
    const result = await rpc.ask({ method: "tools/call", params: { name: "native_launch",
      arguments: executable ? { executable: resolve(executable) } : {} } }, 60000);
    if (result?.isError) throw new Error(result.content?.[0]?.text ?? "PlasticityMCP 启动失败。");
  } finally {
    lines.close();
    child.stdin.end();
    child.kill();
  }
}

async function localJson(path) {
  const response = await fetch(`http://127.0.0.1:${PORT}${path}`, { redirect: "error", signal: AbortSignal.timeout(2500) });
  if (!response.ok) throw new Error(`Plasticity 本地连接响应 ${response.status}。`);
  return response.json();
}

async function findWindow(targetId) {
  let versionInfo;
  try { versionInfo = await localJson("/json/version"); }
  catch { throw new Error("找不到 Plasticity 本地调试会话。请见 README 中的启动方法。"); }
  const version = /Plasticity\/([\d.]+)/.exec(versionInfo["User-Agent"] ?? "")?.[1];
  if (version !== VERSION) throw new Error(`检测到 Plasticity ${version ?? "版本未知"}。此适配器需要 Windows 26.1.3。`);
  const windows = (await localJson("/json/list")).filter((item) =>
    item.type === "page" && typeof item.url === "string" && item.url.includes("/renderer/app_window/index.html"));
  if (targetId) {
    const target = windows.find((item) => item.id === targetId);
    if (!target) throw new Error("找不到指定的 Plasticity 窗口。");
    return target;
  }
  if (windows.length === 1) return windows[0];
  if (windows.length === 0) throw new Error("未找到 Plasticity 建模窗口。请等待程序打开后重试。");
  const list = windows.map((item) => `${item.id}  ${item.title}`).join("\n");
  throw new Error(`找到多个 Plasticity 窗口。请用 --target 选择其中一个。\n${list}`);
}

async function openRenderer(target) {
  const url = new URL(target.webSocketDebuggerUrl);
  if (url.protocol !== "ws:" || !["127.0.0.1", "localhost"].includes(url.hostname)
      || url.port !== String(PORT) || !url.pathname.startsWith("/devtools/page/") || url.username || url.password) {
    throw new Error("该调试地址不属于本地 Plasticity 窗口。");
  }
  url.hostname = "127.0.0.1";
  const socket = new WebSocket(url);
  const channel = requestChannel((data) => socket.send(JSON.stringify(data)));
  socket.addEventListener("message", (event) => channel.receive(event.data));
  const disconnected = () => channel.close(new Error("Plasticity 本地调试连接已断开。"));
  socket.addEventListener("close", disconnected);
  socket.addEventListener("error", disconnected);
  try {
    await new Promise((resolve, reject) => {
      const signal = AbortSignal.timeout(5000);
      const fail = () => reject(new Error("无法连接 Plasticity 建模窗口。"));
      socket.addEventListener("open", resolve, { once: true, signal });
      socket.addEventListener("error", fail, { once: true, signal });
      signal.addEventListener("abort", fail, { once: true });
    });
  } catch (error) {
    socket.close();
    throw error;
  }
  return {
    send: (method, params = {}) => channel.ask({ method, params }),
    close: () => socket.close(),
  };
}

export async function mountInRenderer(renderer) {
  const properties = (objectId) => renderer.send("Runtime.getProperties", { objectId, ownProperties: true });
  let handlerId;
  for (let tries = 0; tries < 45; tries += 1) {
    const {
      result,
    } = await renderer.send("Runtime.evaluate", {
      expression: "document.querySelector('command-log')?.handleCommandStarted",
      objectGroup: OBJECT_GROUP,
    });
    handlerId = result.objectId;
    if (handlerId) break;
    await delay(400);
  }
  if (!handlerId) throw new Error("Plasticity 的命令界面尚未就绪。");
  const handler = await properties(handlerId);
  const scopesId = handler.internalProperties?.find((entry) => entry.name === "[[Scopes]]")?.value?.objectId;
  if (!scopesId) throw new Error("无法读取 26.1.3 的命令上下文。");
  const scopes = (await properties(scopesId)).result;
  const editorScope = scopes.find((entry) => entry.name === "0")?.value;
  const moduleScope = scopes.find((entry) => entry.name === "1")?.value;
  if (!editorScope?.objectId || !moduleScope?.objectId || [editorScope, moduleScope].some((scope) => scope.description === "Global")) {
    throw new Error("Plasticity 命令上下文与 26.1.3 适配器不匹配。");
  }
  const [editorProps, moduleProps] = await Promise.all([properties(editorScope.objectId), properties(moduleScope.objectId)]);
  const editorId = editorProps.result.find((entry) => entry.name === "editor")?.value?.objectId;
  const bindingIds = REQUIRED_BINDINGS.map((name) => moduleProps.result.find((entry) => entry.name === name)?.value?.objectId);
  if (!editorId || bindingIds.some((id) => !id)) throw new Error("该版本缺少装配所需的实体变换接口。");

  const fn = `function (${REQUIRED_BINDINGS.join(", ")}) {
    const host = (${createNativeHost.toString()})(this, { ${REQUIRED_BINDINGS.join(", ")} }, (${createGeometry.toString()})());
    return (${mountPanel.toString()})(host);
  }`;
  const mounted = await renderer.send("Runtime.callFunctionOn", {
    objectId: editorId,
    arguments: bindingIds.map((objectId) => ({ objectId })),
    functionDeclaration: fn,
    objectGroup: OBJECT_GROUP,
    returnByValue: true,
    awaitPromise: true,
  });
  if (mounted.exceptionDetails) {
    throw new Error(mounted.exceptionDetails.exception?.description?.split("\n")[0] ?? "无法打开装配面板。");
  }
  return mounted.result.value;
}

async function main() {
  const { values } = parseArgs({ options: {
    mcp: { type: "string" }, exe: { type: "string" }, target: { type: "string" }, help: { type: "boolean", short: "h" },
  } });
  if (values.help) {
    console.log("node attach.mjs [--mcp <PlasticityMCP/dist/index.js>] [--exe <Plasticity.exe>] [--target <窗口 id>]");
    return;
  }
  if (process.platform !== "win32") throw new Error(`该入口面向 Windows 上的 Plasticity ${VERSION}。`);
  if (values.exe && !values.mcp) throw new Error("--exe 需与 --mcp 一起使用。");
  if (values.mcp) await launchWithBridge(values.mcp, values.exe);
  const renderer = await openRenderer(await findWindow(values.target));
  try {
    console.log(await mountInRenderer(renderer));
  } finally {
    await renderer.send("Runtime.releaseObjectGroup", { objectGroup: OBJECT_GROUP }).catch(() => {});
    renderer.close();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}

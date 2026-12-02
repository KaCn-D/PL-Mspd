import { spawn } from "node:child_process";
import { access } from "node:fs/promises";
import { resolve } from "node:path";
import { createInterface } from "node:readline";
import { setTimeout as delay } from "node:timers/promises";

export const PLASTICITY_VERSION = "26.1.3";
const PORT = 9223;
export const OBJECT_GROUP = "pl-mspd-fasteners";

// Local window discovery follows the PL-Mspd assembly plugin's 26.1.3 adapter.
function requests(write) {
  let sequence = 0;
  let closed;
  const pending = new Map();
  function settle(id, cb) {
    const request = pending.get(id);
    if (!request) return;
    pending.delete(id);
    clearTimeout(request.timer);
    cb(request);
  }
  return {
    send(method, params, timeout = 10000) {
      if (closed) return Promise.reject(closed);
      const id = ++sequence;
      return new Promise((complete, reject) => {
        const timer = timeout ? setTimeout(() => {
          settle(id, (request) => request.reject(new Error(`${method} 响应超时。`)));
        }, timeout) : undefined;
        pending.set(id, { complete, reject, timer });
        try {
          write({ id, method, params });
        } catch (error) {
          settle(id, (request) => request.reject(error));
        }
      });
    },
    receive(data) {
      let reply;
      try { reply = JSON.parse(data); }
      catch { return; }
      settle(reply.id, (request) => {
        if (reply.error) request.reject(new Error(reply.error.message));
        else request.complete(reply.result);
      });
    },
    end(error) {
      closed = error;
      for (const id of pending.keys()) settle(id, (request) => request.reject(error));
    },
  };
}

export async function launchPlasticity(bridgePath, executable) {
  const script = resolve(bridgePath);
  await access(script);
  const bridge = spawn(process.execPath, [script], {
    stdio: ["pipe", "pipe", "inherit"], windowsHide: true,
  });
  const send = (message) => bridge.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", ...message })}\n`);
  const rpc = requests(send);
  const lines = createInterface({ input: bridge.stdout });
  lines.on("line", rpc.receive);
  bridge.on("error", rpc.end);
  bridge.stdin.on("error", rpc.end);
  bridge.on("exit", () => rpc.end(new Error("PlasticityMCP 已退出。")));
  try {
    await rpc.send("initialize", {
      protocolVersion: "2024-11-05", capabilities: {},
      clientInfo: { name: "pl-mspd-fasteners", version: "0.2.0" },
    });
    send({ method: "notifications/initialized" });
    const result = await rpc.send("tools/call", {
      name: "native_launch", arguments: executable ? { executable: resolve(executable) } : {},
    }, 60000);
    if (result?.isError) throw new Error(result.content?.[0]?.text ?? "PlasticityMCP 启动失败。");
  } finally {
    lines.close();
    bridge.stdin.end();
    bridge.kill();
  }
}

async function localJson(path) {
  const response = await fetch(`http://127.0.0.1:${PORT}${path}`, {
    redirect: "error", signal: AbortSignal.timeout(2500),
  });
  if (!response.ok) throw new Error(`本地 Plasticity 调试会话返回 HTTP ${response.status}。`);
  return response.json();
}

export async function findPlasticityWindow(targetId) {
  let info;
  try { info = await localJson("/json/version"); }
  catch { throw new Error("找不到 Plasticity 本地调试会话。请使用启动脚本的 --mcp 参数启动 Plasticity。"); }
  const version = /Plasticity\/([\d.]+)/.exec(info["User-Agent"] ?? "")?.[1];
  if (version !== PLASTICITY_VERSION) {
    throw new Error(`检测到 Plasticity ${version ?? "版本未知"}。该插件适配 Windows ${PLASTICITY_VERSION}。`);
  }
  const windows = (await localJson("/json/list")).filter((target) =>
    target.type === "page" && target.url?.includes("/renderer/app_window/index.html"));
  if (targetId) {
    const target = windows.find((window) => window.id === targetId);
    if (!target) throw new Error("找不到指定的 Plasticity 建模窗口。");
    return target;
  }
  if (windows.length === 1) return windows[0];
  if (!windows.length) throw new Error("Plasticity 建模窗口尚未打开。");
  const choices = windows.map(({ id, title }) => `${id}  ${title}`).join("\n");
  throw new Error(`检测到多个建模窗口，请使用 --target 指定窗口 ID。\n${choices}`);
}

export async function connectRenderer(target) {
  const endpoint = new URL(target.webSocketDebuggerUrl);
  if (endpoint.protocol !== "ws:" || !["localhost", "127.0.0.1"].includes(endpoint.hostname)
      || endpoint.port !== String(PORT) || !/^\/devtools\/page\/[\w-]+$/.test(endpoint.pathname)
      || endpoint.username || endpoint.password || endpoint.search || endpoint.hash) {
    throw new Error("无法确认 Plasticity 的本地窗口调试地址。");
  }
  endpoint.hostname = "127.0.0.1";
  const socket = new WebSocket(endpoint);
  const rpc = requests((message) => socket.send(JSON.stringify(message)));
  socket.addEventListener("message", (event) => rpc.receive(event.data));
  socket.addEventListener("error", () => rpc.end(new Error("Plasticity 的本地窗口连接失败。")));
  const closed = new Promise((done) => socket.addEventListener("close", () => {
    rpc.end(new Error("Plasticity 建模窗口已断开。"));
    done();
  }, { once: true }));
  const signal = AbortSignal.timeout(5000);
  try {
    await new Promise((opened, reject) => {
      const fail = () => reject(new Error("无法连接 Plasticity 建模窗口。"));
      socket.addEventListener("open", opened, { once: true, signal });
      socket.addEventListener("error", fail, { once: true, signal });
      signal.addEventListener("abort", fail, { once: true });
    });
  } catch (error) {
    socket.close();
    throw error;
  }
  return { send: rpc.send, closed, close: () => socket.close() };
}

export async function findImportBindings(renderer) {
  const props = (objectId) => renderer.send("Runtime.getProperties", { objectId, ownProperties: true });
  let handler;
  for (let attempt = 0; attempt < 45; attempt += 1) {
    const reply = await renderer.send("Runtime.evaluate", {
      expression: "document.querySelector('command-log')?.handleCommandStarted",
      objectGroup: OBJECT_GROUP,
    });
    handler = reply.result?.objectId;
    if (handler) break;
    await delay(400);
  }
  if (!handler) throw new Error("Plasticity 命令界面没有完成初始化。");
  const scopesId = (await props(handler)).internalProperties?.find(({ name }) => name === "[[Scopes]]")?.value?.objectId;
  if (!scopesId) throw new Error("当前会话无法访问 26.1.3 的命令上下文。");

  const scopes = (await props(scopesId)).result;
  const localScopes = ["0", "1"].map((index) => scopes.find(({ name }) => name === index)?.value);
  if (localScopes.some((scope) => !scope?.objectId || scope.description === "Global")) {
    throw new Error("Plasticity 命令上下文与 26.1.3 适配器不符。");
  }
  const [editorScope, commandScope] = await Promise.all(localScopes.map(({ objectId }) => props(objectId)));
  const editor = editorScope.result.find(({ name }) => name === "editor")?.value?.objectId;
  const imports = ["ImportCommand", "ExchangeImportFactory"].map((binding) =>
    commandScope.result.find(({ name }) => name === binding)?.value?.objectId);
  if (!editor || imports.some((objectId) => !objectId)) {
    throw new Error("此会话缺少追加 STEP 实体所需的 Plasticity 接口。");
  }
  return { editor, imports };
}

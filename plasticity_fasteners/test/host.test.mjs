import assert from "node:assert/strict";
import test from "node:test";

import { createFastenerHost } from "../host.mjs";

const M6 = { kind: "socket-cap", size: "M6", length: 20 };

function fixture() {
  class Solid {}
  const geometryModel = new Map([[1, { view: new Solid() }]]);
  const initial = new Map(geometryModel);
  const commands = [];
  const imports = [];
  const status = [];
  const busy = [];
  const editor = {
    executor: { isBusy: false },
    backup: { isBusy: false },
    history: { undoStack: [{ name: "initial" }], redoStack: [] },
    document: { _filename: "sample.plasticity" },
    geo: { geometryModel },
    db: { lookupStableId: (version) => version },
    async exec(command) {
      commands.push(command);
      try {
        await command.execute();
        this.history.undoStack.push({ command, previous: initial });
      } catch {
        // The real command executor can consume errors from execute.
      }
    },
    undo() {
      const { previous } = this.history.undoStack.pop();
      geometryModel.clear();
      for (const entry of previous) geometryModel.set(...entry);
    },
  };
  class ImportCommand {
    constructor(host) { this.editor = host; }
  }
  class ExchangeImportFactory {
    resource(command) {
      this.command = command;
      return this;
    }
    async commit() {
      if (this.filePath === "bad.step") throw new Error("STEP conversion failed");
      imports.push([this.filePath, this.command]);
      geometryModel.set(2, { view: new Solid() });
    }
  }
  let submit;
  let unload;
  let removed = false;
  const host = createFastenerHost(editor, ImportCommand, ExchangeImportFactory, {}, (_catalog, request, close) => {
    submit = request;
    unload = close;
    return {
      busy: (value) => busy.push(value),
      status: (message, error) => status.push({ message, error }),
      remove: () => { removed = true; },
    };
  });
  return { editor, host, submit, unload, commands, imports, busy, status, geometryModel, get removed() { return removed; } };
}

test("one click adds a solid through one native undoable import command", async () => {
  const app = fixture();
  const request = app.host.nextRequest();
  app.submit(M6);
  app.submit({ ...M6, size: "M8" });
  assert.deepEqual(await request, M6);
  assert.equal(await app.host.appendStep("M6.step"), 1);
  assert.deepEqual(app.imports, [["M6.step", app.commands[0]]]);
  assert.equal(app.commands[0].remember, false);
  assert.equal(app.geometryModel.size, 2);
  assert.deepEqual(app.busy, [true, false]);
  assert.match(app.status.at(-1).message, /Ctrl\+Z/);
  app.editor.undo();
  assert.deepEqual([...app.geometryModel.keys()], [1]);
});

test("a different document with the same filename cannot receive the generated model", async () => {
  const app = fixture();
  app.submit(M6);
  assert.deepEqual(await app.host.nextRequest(), M6);
  app.editor.document = { _filename: "sample.plasticity" };
  await assert.rejects(app.host.appendStep("M6.step"), /文档或建模历史已变化/);
  assert.equal(app.commands.length, 0);
});

test("an active app command is preserved when starting or finishing generation", async () => {
  const app = fixture();
  app.editor.executor.isBusy = true;
  app.submit(M6);
  assert.equal(app.status.at(-1).error, true);
  assert.deepEqual(app.busy, []);
  app.editor.executor.isBusy = false;
  app.submit(M6);
  await app.host.nextRequest();
  app.editor.executor.isBusy = true;
  await assert.rejects(app.host.appendStep("M6.step"), /先完成当前/);
  assert.equal(app.commands.length, 0);
});

test("kernel errors are reported even when the host consumes them, and the next request can run", async () => {
  const app = fixture();
  app.submit(M6);
  await app.host.nextRequest();
  await assert.rejects(app.host.appendStep("bad.step"), /STEP conversion failed/);
  app.host.failed("转换失败");
  assert.equal(app.status.at(-1).error, true);
  assert.equal(app.geometryModel.size, 1);
  app.submit(M6);
  assert.deepEqual(await app.host.nextRequest(), M6);
  assert.equal(await app.host.appendStep("M6.step"), 1);
});

test("closing the panel ends the pending request and leaves the app model intact", async () => {
  const app = fixture();
  const pending = app.host.nextRequest();
  app.unload();
  assert.equal(await pending, null);
  assert.equal(app.host.nextRequest(), null);
  assert.equal(app.removed, true);
  assert.equal(app.geometryModel.size, 1);
});

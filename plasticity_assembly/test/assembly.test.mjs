import assert from "node:assert/strict";
import { Session } from "node:inspector";
import { test } from "node:test";

import { mountInRenderer } from "../attach.mjs";
import { createGeometry } from "../src/geometry.mjs";
import { createNativeHost } from "../src/host.mjs";

const geometry = createGeometry();
const eps = 1e-10;
const closeTo = (actual, expected) => assert.ok(Math.abs(actual - expected) < eps, `${actual} ≠ ${expected}`);
const vector = (actual, expected) => actual.forEach((n, index) => closeTo(n, expected[index]));
const fixtureFrame = (point, axis) => ({ point, axis });

test("planar mate preserves in-plane position and handles opposing normals and millimetres", () => {
  const base = fixtureFrame([0, 0, 0.020], [0, 0, 1]);
  const moving = fixtureFrame([0.030, -0.040, 0.150], [0, 0, 1]);
  const pose = geometry.matePose("plane", base, moving, 3, false);
  const frame = geometry.transformFrame(moving, pose);
  vector(frame.point, [0.030, -0.040, 0.023]);
  vector(frame.axis, [0, 0, -1]);
});

test("axis and insertion keep distinct axial freedoms", () => {
  const base = fixtureFrame([0.1, 0.2, 0.3], [1, 0, 0]);
  const moving = fixtureFrame([0.7, 0.5, 0.4], [0, 0, 1]);
  const coax = geometry.transformFrame(moving, geometry.matePose("axis", base, moving, 0, false));
  vector(coax.point, [0.7, 0.2, 0.3]);
  vector(coax.axis, [1, 0, 0]);
  const seated = geometry.transformFrame(moving, geometry.matePose("insert", base, moving, -15, true));
  vector(seated.point, [0.085, 0.2, 0.3]);
  vector(seated.axis, [-1, 0, 0]);
});

test("circle data from native edge samples reconstructs centre, axis and radius", () => {
  const sample = (fraction) => {
    const angle = fraction * 2 * Math.PI;
    return [0.012, 0.02 + 0.003 * Math.cos(angle), 0.03 + 0.003 * Math.sin(angle)];
  };
  const f = geometry.circleFrame(sample(0), sample(1 / 3), sample(2 / 3), sample(1 / 6));
  vector(f.point, [0.012, 0.02, 0.03]);
  vector(f.axis, [1, 0, 0]);
  closeTo(f.radius, 0.003);
  assert.throws(() => geometry.circleFrame(sample(0), sample(0), sample(0), sample(1 / 6)), /圆边太小/);
});

test("placement order follows the fixed-to-moving graph and rejects cycles and two drivers", () => {
  const mate = (id, base, moving) => ({ id, base: { body: base }, moving: { body: moving } });
  const one = mate("one", 1, 2);
  const two = mate("two", 2, 3);
  assert.deepEqual(geometry.orderedMates([{ body: 1 }], [two, one]), [one, two]);
  assert.throws(() => geometry.orderedMates([], [one, mate("cycle", 2, 1)]), /循环/);
  assert.throws(() => geometry.orderedMates([], [one, mate("duplicate", 3, 2)]), /一个配合驱动/);
  assert.throws(() => geometry.orderedMates([{ body: 2 }], [one]), /固定基准/);
});

function nativeFixture() {
  const point = ([x, y, z]) => ({ x, y, z });
  class Solid {
    constructor(id, versionId) { this.id = id; this.versionId = versionId; }
  }
  class GroupSelectedCommand {}
  class Quaternion {
    constructor(...values) { this.values = values; }
  }
  class MoveItemAndEmptyFactory {
    constructor() { this.move = { fromArray: (numbers) => { this.delta = numbers; } }; }
    resource() { return this; }
    commit() { replaceItem(this.items[0], { pivot: [0, 0, 0], quaternion: [0, 0, 0, 1], delta: this.delta }); }
  }
  class RotateItemAndEmptyFactory {
    constructor() {
      this.pivot = { fromArray: (numbers) => { this.origin = numbers; } };
      this.rotation = { copy: (q) => { this.quaternion = q.values; } };
    }
    resource() { return this; }
    commit() { replaceItem(this.items[0], { pivot: this.origin, quaternion: this.quaternion, delta: [0, 0, 0] }); }
  }
  const stableIds = new Map();
  const items = new Map();
  const selection = { faces: [], edges: [], solids: [] };
  const history = [];
  const locked = new Set();
  let sequence = 0;
  const editor = {
    windowLoaded: true, document: { _filename: "D:\\assembly.plasticity" }, geo: { geometryModel: items },
    executor: { isBusy: false }, selection: { selected: selection },
    db: { lookupStableId: (version) => stableIds.get(version), nodes: {
      item2key: (view) => view.id, getName: (id) => `Part ${id}`, isLocked: (id) => locked.has(id),
    } },
    commands: { GroupSelectedCommand },
    async exec(command) {
      try { await command.execute(); history.push(command); }
      catch { /* the native executor reports command errors itself */ }
    },
  };
  function addItem(id, frame) {
    const rev = ++sequence;
    const view = new Solid(id, rev);
    stableIds.set(rev, id);
    const entity = {
      Id: () => rev + 100, IsPlanar: () => true,
      FindMidpoint: () => ({ position: point(frame.point), normal: point(frame.axis) }),
    };
    const model = { GetFaces: () => ({ Size: () => 1, Get: () => entity }) };
    const entry = { view, model, entity, frame };
    items.set(rev, entry);
    return entry;
  }
  function getItem(id) {
    return [...items.values()].find((item) => item.view.id === id);
  }
  function replaceItem(view, pose) {
    const old = getItem(view.id);
    assert.equal(old.view, view, "each native factory receives the latest item revision");
    items.delete(view.versionId);
    addItem(view.id, geometry.transformFrame(old.frame, pose));
  }
  function pick(host, id) {
    const { view, entity } = getItem(id);
    selection.faces = [{ parentItem: view, entityId: entity.Id() }];
    return host.captureReference("plane");
  }
  const bindings = { MoveItemAndEmptyFactory, RotateItemAndEmptyFactory, Quaternion };
  return { editor, bindings, addItem, getItem, history, locked, pick };
}

test("native adapter places solids, rebinds changed topology and saves the chain as one command", async () => {
  const { editor, bindings, addItem, getItem, history, pick } = nativeFixture();
  addItem(1, fixtureFrame([0, 0, 0.02], [0, 0, 1]));
  addItem(2, fixtureFrame([0.03, 0, 0.15], [0, 0, 1]));
  addItem(3, fixtureFrame([0.06, 0, 0.17], [0, 0, -1]));
  const host = createNativeHost(editor, bindings, geometry);
  const mate = (id, base, moving) => ({ id, kind: "plane", base: pick(host, base), moving: pick(host, moving),
    offsetMm: 3, flip: false });
  const assembly = { schema: 1, anchors: [{ body: 1, label: "Part 1" }], mates: [mate("B", 2, 3), mate("A", 1, 2)] };

  const applied = await host.apply(assembly);
  assert.equal(history.length, 1);
  vector(getItem(1).frame.point, [0, 0, 0.02]);
  vector(getItem(2).frame.point, [0.03, 0, 0.023]);
  vector(getItem(2).frame.axis, [0, 0, -1]);
  vector(getItem(3).frame.point, [0.06, 0, 0.020]);
  vector(getItem(3).frame.axis, [0, 0, 1]);
  assert.notEqual(applied.mates[1].moving.entity, assembly.mates[1].moving.entity);
  assert.deepEqual(host.resolveAssembly(JSON.parse(JSON.stringify(applied)), true), applied);
  await host.apply(applied);
  assert.equal(history.length, 1, "an idempotent recompute does not add history");
});

test("adapter rejects a locked object or stale reference before queuing any geometry command", async () => {
  const { editor, bindings, addItem, getItem, history, locked, pick } = nativeFixture();
  addItem(1, fixtureFrame([0, 0, 0], [0, 0, 1]));
  addItem(2, fixtureFrame([0, 0, 0.05], [0, 0, 1]));
  const host = createNativeHost(editor, bindings, geometry);
  const mate = { id: "1", kind: "plane", base: pick(host, 1), moving: pick(host, 2), offsetMm: 0, flip: false };
  const assembly = { schema: 1, anchors: [], mates: [mate] };
  locked.add(2);
  await assert.rejects(host.apply(assembly), /锁定/);
  locked.delete(2);
  editor.geo.geometryModel.delete(getItem(2).view.versionId);
  addItem(2, fixtureFrame([0, 0, 0.2], [0, 0, 1]));
  await assert.rejects(host.apply(assembly), /参照已变化/);
  assert.equal(history.length, 0);
});

test("renderer attachment checks the required adapter bindings before mounting", async () => {
  const entry = (name, objectId) => ({ name, value: { objectId } });
  const requests = [];
  function renderer(includeQuaternion) {
    return { async send(method, params) {
      requests.push(method);
      switch (method) {
        case "Runtime.evaluate": return { result: { objectId: "handler" } };
        case "Runtime.callFunctionOn":
          assert.equal(params.objectId, "editor-instance");
          assert.deepEqual(params.arguments.map((arg) => arg.objectId), ["move", "rotate", "quaternion"]);
          assert.equal(typeof new Function(`return (${params.functionDeclaration})`)(), "function");
          return { result: { value: "装配面板已打开" } };
        case "Runtime.getProperties":
          if (params.objectId === "handler") return { internalProperties: [entry("[[Scopes]]", "scopes")] };
          if (params.objectId === "scopes") return { result: [entry("0", "editor"), entry("1", "module")] };
          if (params.objectId === "editor") return { result: [entry("editor", "editor-instance")] };
          return { result: [entry("MoveItemAndEmptyFactory", "move"), entry("RotateItemAndEmptyFactory", "rotate"),
            ...(includeQuaternion ? [entry("Quaternion", "quaternion")] : [])] };
        default: throw new Error(`Unexpected call ${method}`);
      }
    } };
  }
  await assert.rejects(mountInRenderer(renderer(false)), /缺少装配/);
  assert.equal(requests.includes("Runtime.callFunctionOn"), false);
  assert.equal(await mountInRenderer(renderer(true)), "装配面板已打开");
});

test("attachment resolves the editor and factories through the actual V8 inspector", async () => {
  const fixture = nativeFixture();
  const { MoveItemAndEmptyFactory, RotateItemAndEmptyFactory, Quaternion } = fixture.bindings;
  const bindLogHandler = (editor) => () => [editor, MoveItemAndEmptyFactory, RotateItemAndEmptyFactory, Quaternion];
  const commandLog = { handleCommandStarted: bindLogHandler(fixture.editor) };
  let opened = 0;
  globalThis.document = {
    querySelector: () => commandLog,
    getElementById: () => ({ dispatchEvent() { opened += 1; } }),
  };
  const inspector = new Session();
  inspector.connect();
  try {
    const renderer = { send: (method, params) => new Promise((resolve, reject) => {
      inspector.post(method, params, (error, result) => error ? reject(error) : resolve(result));
    }) };
    assert.equal(await mountInRenderer(renderer), "装配面板已打开");
    assert.equal(opened, 1);
  } finally {
    inspector.disconnect();
    delete globalThis.document;
  }
});

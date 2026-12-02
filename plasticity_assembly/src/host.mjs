/** Adapter for the native Windows 26.1.3 editor. Keep version-specific calls here. */
export function createNativeHost(editor, bindings, geometry) {
  const { MoveItemAndEmptyFactory, RotateItemAndEmptyFactory, Quaternion } = bindings;
  if (!editor.geo?.geometryModel?.[Symbol.iterator] || !editor.selection?.selected
      || typeof editor.db?.lookupStableId !== "function" || typeof editor.exec !== "function"
      || typeof editor.commands?.GroupSelectedCommand !== "function"
      || [MoveItemAndEmptyFactory, RotateItemAndEmptyFactory, Quaternion].some((fn) => typeof fn !== "function")) {
    throw new Error("当前 Plasticity 场景接口与 26.1.3 适配器不匹配。");
  }

  const position = (vector) => {
    const result = [vector?.x, vector?.y, vector?.z];
    if (!result.every(Number.isFinite)) throw new Error("无法读取参照的几何坐标。");
    return result;
  };
  const collection = (model, type) => type === "plane" ? model.GetFaces() : model.GetEdges();

  function pickedSolid(view) {
    const body = editor.db.lookupStableId(view?.versionId);
    if (!Number.isSafeInteger(body) || view?.constructor?.name !== "Solid") {
      throw new Error("请选择 Plasticity 中的独立闭合实体。");
    }
    return body;
  }

  function findBody(body) {
    for (const [version, item] of editor.geo.geometryModel) {
      if (editor.db.lookupStableId(version) !== body || item.view?.constructor?.name !== "Solid") continue;
      const key = editor.db.nodes.item2key(item.view);
      const label = editor.db.nodes.getName(key) || `实体 ${body}`;
      return { view: item.view, model: item.model, key, body, label, revision: String(version) };
    }
    throw new Error(`找不到实体 ${body}。请重新捕获配合参照。`);
  }

  function frame(entity, type) {
    if (type === "plane") {
      if (!entity.IsPlanar()) return null;
      const middle = entity.FindMidpoint();
      return { point: position(middle.position), axis: geometry.unit(position(middle.normal)) };
    }
    if (!entity.IsCircle()) return null;
    const sample = (t) => position(entity.GetPointAndTangent(t).position);
    return geometry.circleFrame(sample(0), sample(1 / 3), sample(2 / 3), sample(1 / 6));
  }

  function reference(item, entity, type, savedFrame = null) {
    const shape = savedFrame ?? frame(entity, type);
    if (shape === null) return null;
    return { body: item.body, label: item.label, revision: item.revision,
      entity: String(entity.Id()), type, ...shape };
  }

  function documentStamp() {
    return {
      token: editor.document,
      path: typeof editor.document?._filename === "string" ? editor.document._filename : "",
      unsaved: Boolean(editor.hasUnsavedChanges),
    };
  }

  function requireIdle() {
    if (editor.executor?.isBusy) throw new Error("请先完成当前 Plasticity 建模命令。");
  }

  function captureReference(type) {
    requireIdle();
    const selection = editor.selection.selected;
    const faces = Array.from(selection.faces ?? []);
    const edges = Array.from(selection.edges ?? []);
    const selected = type === "plane" ? faces : edges;
    if (selected.length !== 1 || faces.length + edges.length !== 1) {
      throw new Error(type === "plane" ? "请在视窗中选择一个平面。" : "请在视窗中选择一条圆边。");
    }
    const view = selected[0];
    const item = findBody(pickedSolid(view.parentItem));
    const entities = collection(item.model, type);
    for (let i = 0; i < entities.Size(); i += 1) {
      const entity = entities.Get(i);
      if (String(entity.Id()) !== String(view.entityId)) continue;
      const picked = reference(item, entity, type);
      if (picked) return picked;
      throw new Error(type === "plane" ? "该面不是平面。" : "该边不是圆边。");
    }
    throw new Error("选中的参照已失效。请从视窗重新选择。");
  }

  function captureBody() {
    requireIdle();
    const solids = Array.from(editor.selection.selected.solids ?? []);
    if (solids.length !== 1) throw new Error("请在视窗或大纲中选择一个完整实体。");
    const item = findBody(pickedSolid(solids[0]));
    return { body: item.body, label: item.label };
  }

  function matchReference(ref, item, restoring) {
    if (restoring && ref.label !== item.label) throw new Error(`实体 ${ref.label} 的名称已改变。请重新捕获。`);
    const entities = collection(item.model, ref.type);
    let match = null;
    for (let i = 0; i < entities.Size(); i += 1) {
      const entity = entities.Get(i);
      if (item.revision === ref.revision && String(entity.Id()) !== ref.entity) continue;
      let value;
      try {
        value = reference(item, entity, ref.type);
      } catch (error) {
        if (item.revision === ref.revision) throw error;
        continue;
      }
      if (value?.type === "circle" && value.axis.reduce((dot, n, i) => dot + n * ref.axis[i], 0) < 0) {
        value.axis = value.axis.map((n) => -n);
      }
      if (!value || !geometry.framesMatch(ref, value)) continue;
      if (match) throw new Error(`实体 ${ref.label} 有多个匹配参照。请重新捕获。`);
      match = value;
    }
    if (!match) throw new Error(`实体 ${ref.label} 的配合参照已变化。请编辑该配合并重新捕获。`);
    return match;
  }

  function validateReference(ref, type) {
    const vector = (value) => Array.isArray(value) && value.length === 3 && value.every(Number.isFinite);
    if (!ref || !Number.isSafeInteger(ref.body) || typeof ref.label !== "string" || ref.type !== type
        || typeof ref.revision !== "string" || typeof ref.entity !== "string"
        || !vector(ref.point) || !vector(ref.axis) || Math.abs(Math.hypot(...ref.axis) - 1) > 1e-6
        || (type === "circle" && !(Number.isFinite(ref.radius) && ref.radius > 0))) {
      throw new Error("配合文件包含无效的几何参照。");
    }
  }

  function resolveAssembly(assembly, restoring = false) {
    if (assembly?.schema !== 1 || !Array.isArray(assembly.anchors) || !Array.isArray(assembly.mates)) {
      throw new Error("无法读取该版本的装配数据。");
    }
    const anchors = assembly.anchors.map((anchor) => {
      if (!anchor || !Number.isSafeInteger(anchor.body) || typeof anchor.label !== "string") {
        throw new Error("配合文件包含无效的固定基准。");
      }
      const item = findBody(anchor.body);
      if (restoring && anchor.label !== item.label) throw new Error(`固定基准 ${anchor.label} 的名称已改变。`);
      return { body: item.body, label: item.label };
    });
    const ids = new Set();
    const mates = assembly.mates.map((mate) => {
      if (!mate || typeof mate.id !== "string" || ids.has(mate.id) || !["plane", "axis", "insert"].includes(mate.kind)
          || !Number.isFinite(mate.offsetMm) || typeof mate.flip !== "boolean") {
        throw new Error("配合文件包含无效的配合记录。");
      }
      ids.add(mate.id);
      const type = mate.kind === "plane" ? "plane" : "circle";
      validateReference(mate.base, type);
      validateReference(mate.moving, type);
      return {
        id: mate.id, kind: mate.kind, offsetMm: mate.offsetMm, flip: mate.flip,
        base: matchReference(mate.base, findBody(mate.base.body), restoring),
        moving: matchReference(mate.moving, findBody(mate.moving.body), restoring),
      };
    });
    geometry.orderedMates(anchors, mates);
    return { schema: 1, anchors, mates };
  }

  function plan(assembly) {
    const motions = new Map();
    const operations = [];
    for (const mate of geometry.orderedMates(assembly.anchors, assembly.mates)) {
      const parent = motions.get(mate.base.body);
      const base = parent ? geometry.transformFrame(mate.base, parent) : mate.base;
      const pose = geometry.matePose(mate.kind, base, mate.moving, mate.offsetMm, mate.flip);
      if (!geometry.changesPosition(pose) && !geometry.changesRotation(pose)) continue;
      const item = findBody(mate.moving.body);
      if (editor.db.nodes.isLocked(item.key)) throw new Error(`移动实体 ${item.label} 已在 Plasticity 中锁定。`);
      motions.set(item.body, pose);
      operations.push({ body: item.body, pose });
    }
    const update = (ref) => {
      const move = motions.get(ref.body);
      return move ? { ...geometry.transformFrame(ref, move), revision: "" } : ref;
    };
    const expected = { ...assembly, mates: assembly.mates.map((mate) => ({
      ...mate, base: update(mate.base), moving: update(mate.moving),
    })) };
    return { operations, expected };
  }

  async function place(command, { body, pose }) {
    let view = findBody(body).view;
    if (geometry.changesRotation(pose)) {
      const rotate = new RotateItemAndEmptyFactory(editor).resource(command);
      rotate.items = [view];
      rotate.pivot.fromArray(pose.pivot);
      rotate.rotation.copy(new Quaternion(...pose.quaternion));
      await rotate.commit();
      view = findBody(body).view;
    }
    if (geometry.changesPosition(pose)) {
      const move = new MoveItemAndEmptyFactory(editor).resource(command);
      move.items = [view];
      move.move.fromArray(pose.delta);
      await move.commit();
    }
  }

  async function apply(assembly) {
    requireIdle();
    if (editor.backup?.isBusy) throw new Error("Plasticity 正在备份，完成后可重新应用配合。");
    const checked = resolveAssembly(assembly);
    const { operations, expected } = plan(checked);
    if (operations.length === 0) return checked;

    let executed = false;
    let failure;
    let solved;
    const command = new editor.commands.GroupSelectedCommand(editor);
    command.remember = false;
    command.execute = async function () {
      executed = true;
      try {
        for (const operation of operations) await place(this, operation);
        solved = resolveAssembly(expected);
      } catch (error) {
        failure = error;
        throw error;
      }
    };
    await editor.exec(command);
    if (failure) throw new Error(`原生变换未通过核对，请检查当前零件位置。${failure.message}`, { cause: failure });
    if (!executed) throw new Error("Plasticity 未执行配合命令。");
    return solved;
  }

  return { captureReference, captureBody, documentStamp, resolveAssembly, apply };
}

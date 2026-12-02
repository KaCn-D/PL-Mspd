/** Rigid assembly geometry. Positions are metres, angles use unit quaternions. */
export function createGeometry() {
  const add = (a, b) => a.map((x, i) => x + b[i]);
  const subtract = (a, b) => a.map((x, i) => x - b[i]);
  const scale = (a, s) => a.map((x) => x * s);
  const dot = (a, b) => a.reduce((sum, x, i) => sum + x * b[i], 0);
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const norm = (a) => Math.hypot(...a);

  function unit(a) {
    const size = norm(a);
    if (!Number.isFinite(size) || size < 1e-14) throw new Error("几何方向无效或参照尺寸过小。");
    return scale(a, 1 / size);
  }

  function align(a, b) {
    const cosine = Math.max(-1, Math.min(1, dot(a, b)));
    if (cosine > 1 - 1e-14) return [0, 0, 0, 1];
    if (cosine < -1 + 1e-14) {
      const guide = Math.abs(a[0]) < 0.8 ? [1, 0, 0] : [0, 1, 0];
      return [...unit(cross(a, guide)), 0];
    }
    return unit([...cross(a, b), 1 + cosine]);
  }

  function rotate(v, q) {
    const axis = q.slice(0, 3);
    const twice = scale(cross(axis, v), 2);
    return add(add(v, scale(twice, q[3])), cross(axis, twice));
  }

  // IsCircle is established by the native kernel before this function is called.
  function circleFrame(p0, p1, p2, checkPoint) {
    const a = subtract(p1, p0);
    const b = subtract(p2, p0);
    const length = Math.max(norm(a), norm(b));
    if (length < 1e-7) throw new Error("圆边太小，无法读取稳定的圆心。");
    const u = scale(a, 1 / length);
    const v = scale(b, 1 / length);
    const w = cross(u, v);
    const squared = dot(w, w);
    if (squared < 1e-8) throw new Error("圆弧跨度太小。请选择完整圆边或跨度更大的圆弧。");
    const terms = add(scale(cross(v, w), dot(u, u)), scale(cross(w, u), dot(v, v)));
    const point = add(p0, scale(terms, length / (2 * squared)));
    const axis = unit(w);
    const radius = norm(subtract(p0, point));
    const relative = subtract(checkPoint, point);
    const tolerance = Math.max(1e-8, radius * 1e-6);
    if (Math.abs(dot(relative, axis)) > tolerance || Math.abs(norm(relative) - radius) > tolerance) {
      throw new Error("圆边采样与圆几何不一致。请选择其他圆边。");
    }
    return { point, axis, radius };
  }

  function matePose(kind, base, moving, offsetMm, flip) {
    if (!["plane", "axis", "insert"].includes(kind)) throw new Error("配合类型无效。");
    if (!Number.isFinite(offsetMm)) throw new Error("偏移距离必须为有效数字。");
    const sign = kind === "plane" ? (flip ? 1 : -1) : (flip ? -1 : 1);
    const quaternion = align(moving.axis, scale(base.axis, sign));
    const separation = subtract(base.point, moving.point);
    const axialDistance = dot(separation, base.axis);
    const offset = offsetMm / 1000;
    let delta;
    if (kind === "plane") delta = scale(base.axis, axialDistance + offset);
    else if (kind === "axis") delta = subtract(separation, scale(base.axis, axialDistance));
    else delta = add(separation, scale(base.axis, offset));
    return { pivot: moving.point, quaternion, delta };
  }

  function transformFrame(ref, pose) {
    return {
      ...ref,
      point: add(add(pose.pivot, rotate(subtract(ref.point, pose.pivot), pose.quaternion)), pose.delta),
      axis: unit(rotate(ref.axis, pose.quaternion)),
    };
  }

  function framesMatch(a, b, tolerance = 1e-6) {
    return a.type === b.type && norm(subtract(a.point, b.point)) <= tolerance
      && norm(subtract(a.axis, b.axis)) <= 1e-5
      && (a.type !== "circle" || Math.abs(a.radius - b.radius) <= tolerance);
  }

  function orderedMates(anchors, mates) {
    const movingToMate = new Map();
    const fixed = new Set(anchors.map((anchor) => anchor.body));
    for (const mate of mates) {
      const body = mate.moving.body;
      if (mate.base.body === body) throw new Error("配合需要两个不同的零件。");
      if (fixed.has(body)) throw new Error("移动零件已设为固定基准。");
      if (movingToMate.has(body)) throw new Error("每个移动零件可由一个配合驱动。可在列表中编辑该配合。");
      movingToMate.set(body, mate);
    }
    const ready = new Set();
    const visiting = new Set();
    const result = [];
    function visit(mate) {
      const id = mate.moving.body;
      if (ready.has(id)) return;
      if (visiting.has(id)) throw new Error("配合形成循环。请调整基准零件或配合方向。");
      visiting.add(id);
      const parentMate = movingToMate.get(mate.base.body);
      if (parentMate) visit(parentMate);
      visiting.delete(id);
      ready.add(id);
      result.push(mate);
    }
    for (const mate of mates) visit(mate);
    return result;
  }

  const changesRotation = (pose) => norm(pose.quaternion.slice(0, 3)) > 1e-8;
  const changesPosition = (pose) => norm(pose.delta) > 1e-9;
  return { unit, circleFrame, matePose, transformFrame, framesMatch, orderedMates, changesRotation, changesPosition };
}

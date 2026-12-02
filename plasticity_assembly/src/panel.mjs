/** Mount a nonmodal panel in Plasticity's renderer. No external browser UI. */
export function mountPanel(host) {
  const id = "pl-mspd-assembly";
  const existing = document.getElementById(id);
  if (existing) {
    existing.dispatchEvent(new Event("pl-mspd-open"));
    return "装配面板已打开";
  }

  const element = document.createElement("div");
  element.id = id;
  const shadow = element.attachShadow({ mode: "open" });
  shadow.innerHTML = `
    <style>
      :host { position:fixed; z-index:9997; top:76px; right:14px; color:#e8e8eb;
        font:13px/1.45 system-ui, "Microsoft YaHei UI", sans-serif; color-scheme:dark; }
      * { box-sizing:border-box; }
      [hidden] { display:none !important; }
      section { width:min(352px, calc(100vw - 28px)); max-height:calc(100vh - 88px); overflow:auto;
        background:#212126; border:1px solid #4b4b54; border-radius:8px; box-shadow:0 10px 30px #0005; }
      header, main, footer { padding:11px 12px; }
      header { display:flex; justify-content:space-between; align-items:center; border-bottom:1px solid #414149; }
      header strong { font-size:14px; }
      main { display:grid; gap:11px; }
      label { display:grid; gap:4px; min-width:0; }
      .row { display:grid; grid-template-columns:1fr 1fr; gap:7px; align-items:end; }
      button, input, select { min-width:0; min-height:29px; color:inherit; background:#303038;
        border:1px solid #555560; border-radius:4px; font:inherit; }
      button { padding:4px 7px; cursor:pointer; }
      input, select { padding:4px 7px; }
      button:hover:not(:disabled) { background:#3e3e4a; }
      :focus-visible { outline:2px solid #91b7f1; outline-offset:1px; }
      button:disabled, input:disabled { opacity:.55; cursor:default; }
      .primary { background:#2e496e; border-color:#5075a9; }
      .primary:hover:not(:disabled) { background:#3b5c87; }
      .check { display:flex; gap:5px; align-items:center; }
      .check input { min-height:0; }
      .caption { font-size:12px; color:#bdbdc7; min-height:17px; overflow-wrap:anywhere; }
      footer { border-top:1px solid #414149; overflow-wrap:anywhere; }
    </style>
    <button id="launcher" type="button" aria-controls="panel" hidden>装配</button>
    <section id="panel" aria-label="装配">
      <header><strong>装配</strong><button id="close" type="button" aria-label="折叠装配面板">折叠</button></header>
      <main>
        <label>配合列表<select id="records" aria-label="配合列表"></select></label>
        <label>配合类型<select id="kind">
          <option value="plane">平面贴合 / 距离</option><option value="axis">圆边同轴</option>
          <option value="insert">圆边插入</option></select></label>
        <div class="row">
          <button type="button" id="base">捕获基准参照</button><button type="button" id="moving">捕获移动参照</button>
          <span class="caption" id="base-caption"></span><span class="caption" id="moving-caption"></span>
        </div>
        <div class="row">
          <label>偏移 (mm)<input id="offset" type="number" value="0" step="any"></label>
          <label class="check"><input id="flip" type="checkbox">翻转方向</label>
        </div>
        <div class="row">
          <button class="primary" type="button" id="apply">应用配合</button><button type="button" id="solve">重算装配</button>
          <button type="button" id="ground">固定 / 解除所选实体</button><button type="button" id="remove">删除配合</button>
        </div>
        <span class="caption" id="anchors"></span>
        <div class="row">
          <button type="button" id="save">导出配合…</button><button type="button" id="open">打开配合…</button>
        </div>
        <input id="file" type="file" accept="application/json,.json" hidden>
      </main>
      <footer id="status" role="status" aria-live="polite"></footer>
    </section>`;
  document.body.append(element);
  const get = (name) => shadow.getElementById(name);
  const labels = { plane: "平面", axis: "同轴", insert: "插入" };
  const fresh = () => ({ kind: "plane", base: null, moving: null, offsetMm: 0, flip: false });
  let project = { schema: 1, anchors: [], mates: [] };
  let draft = fresh();
  let active = "";
  let stamp = host.documentStamp();
  let busy = false;

  const setStatus = (message) => { get("status").textContent = message; };
  const geometryType = (kind) => kind === "plane" ? "plane" : "circle";
  const hint = () => geometryType(draft.kind) === "plane" ? "选择平面后捕获参照。" : "选择圆边后捕获参照。";
  const normalPath = (path) => path.replaceAll("\\", "/").toLowerCase();

  function documentContext() {
    const next = host.documentStamp();
    const bothSaved = Boolean(stamp.path && next.path);
    if (next.token !== stamp.token || (bothSaved && normalPath(next.path) !== normalPath(stamp.path))
        || (stamp.path && !next.path)) {
      project = { schema: 1, anchors: [], mates: [] };
      draft = fresh();
      active = "";
      setStatus("已切换模型。可为当前模型新建配合，或打开对应的配合文件。");
    }
    stamp = next;
  }

  function render() {
    const records = get("records");
    records.replaceChildren(new Option("新建配合", ""), ...project.mates.map((mate) =>
      new Option(`${labels[mate.kind]} · ${mate.base.label} → ${mate.moving.label}`, mate.id)));
    records.value = active;
    get("kind").value = draft.kind;
    get("offset").value = draft.offsetMm;
    get("offset").disabled = busy || draft.kind === "axis";
    get("flip").checked = draft.flip;
    const subtitle = (ref) => ref ? `${ref.label} · ${ref.type === "plane" ? "平面" : "圆边"}` : "未捕获参照";
    get("base-caption").textContent = subtitle(draft.base);
    get("moving-caption").textContent = subtitle(draft.moving);
    const anchors = project.anchors.map((anchor) => anchor.label).join("、");
    get("anchors").textContent = anchors ? `固定基准 · ${anchors}` : "首个配合的基准实体会自动固定。";
    get("remove").disabled = busy || !active;
    get("solve").disabled = busy || project.mates.length === 0;
    get("apply").disabled = busy || !draft.base || !draft.moving;
  }

  function collapse(value) {
    get("panel").hidden = value;
    get("launcher").hidden = !value;
    if (!value) {
      documentContext();
      render();
    }
  }

  async function run(action) {
    if (busy) return;
    documentContext();
    busy = true;
    render();
    try {
      await action();
    } catch (error) {
      setStatus(error?.message ?? String(error));
    } finally {
      busy = false;
      render();
    }
  }

  function draftFromRecord() {
    const saved = project.mates.find((mate) => mate.id === active);
    draft = saved ? { ...saved } : fresh();
  }

  get("records").addEventListener("change", () => {
    documentContext();
    if (!busy) {
      active = get("records").value;
      draftFromRecord();
      setStatus(hint());
    }
    render();
  });
  get("kind").addEventListener("change", () => {
    documentContext();
    if (!busy) {
      const kind = get("kind").value;
      if (geometryType(draft.kind) !== geometryType(kind)) {
        draft.base = draft.moving = null;
        draft.flip = false;
      }
      draft.kind = kind;
      setStatus(hint());
    }
    render();
  });
  get("offset").addEventListener("input", (event) => { draft.offsetMm = event.target.value; });
  get("flip").addEventListener("change", (event) => { draft.flip = event.target.checked; });

  for (const role of ["base", "moving"]) {
    get(role).addEventListener("click", () => run(() => {
      draft[role] = host.captureReference(geometryType(draft.kind));
      setStatus(role === "base" ? "已捕获基准参照。请从另一个实体选择移动参照。" : "已捕获移动参照。");
    }));
  }

  get("apply").addEventListener("click", () => run(async () => {
    const { base, moving, kind, flip, offsetMm } = draft;
    if (!base || !moving) throw new Error("请捕获两个参照。");
    const offset = kind === "axis" ? 0 : Number(offsetMm);
    if (!Number.isFinite(offset) || (kind !== "axis" && offsetMm === "")) throw new Error("请输入偏移距离，贴合时输入 0。");
    let sequence = 1;
    while (project.mates.some((mate) => mate.id === String(sequence))) sequence += 1;
    const record = { id: active || String(sequence), kind, base, moving, offsetMm: offset, flip };
    const mates = project.mates.filter((mate) => mate.id !== record.id);
    mates.push(record);
    const anchors = !active && project.mates.length === 0 && project.anchors.length === 0
      ? [{ body: base.body, label: base.label }] : project.anchors;
    setStatus("正在应用配合…");
    project = await host.apply({ schema: 1, anchors, mates });
    active = record.id;
    draftFromRecord();
    setStatus("配合已应用。新建下一项，或在列表中编辑当前配合。");
  }));

  get("solve").addEventListener("click", () => run(async () => {
    setStatus("正在重算…");
    project = await host.apply(project);
    draftFromRecord();
    setStatus(`已核对 ${project.mates.length} 项配合。`);
  }));

  get("ground").addEventListener("click", () => run(() => {
    const part = host.captureBody();
    if (project.mates.some((mate) => mate.moving.body === part.body)) {
      throw new Error("该零件由现有配合驱动。请先删除该项配合。");
    }
    const fixed = project.anchors.some((anchor) => anchor.body === part.body);
    project.anchors = fixed ? project.anchors.filter((anchor) => anchor.body !== part.body) : [...project.anchors, part];
    setStatus(fixed ? `已解除 ${part.label} 的基准固定。` : `已将 ${part.label} 设为装配基准。`);
  }));

  get("remove").addEventListener("click", () => run(() => {
    project.mates = project.mates.filter((mate) => mate.id !== active);
    active = "";
    draftFromRecord();
    setStatus("已删除配合记录。可为该零件重新建立配合。");
  }));

  get("save").addEventListener("click", () => run(() => {
    if (!stamp.path || stamp.unsaved) throw new Error("请先在 Plasticity 保存当前 .plasticity 模型。");
    const checked = host.resolveAssembly(project);
    const blob = new Blob([JSON.stringify({ ...checked, documentPath: stamp.path }, null, 2)], { type: "application/json" });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    const basename = stamp.path.replaceAll("\\", "/").split("/").pop();
    link.download = `${basename.replace(/\.plasticity$/i, "")}.assembly.json`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 30000);
    setStatus("已发起配合文件下载。请将它与 .plasticity 模型一起保存。");
  }));

  get("open").addEventListener("click", () => {
    if (!busy) get("file").click();
  });
  get("file").addEventListener("change", () => run(async () => {
    const input = get("file");
    const file = input.files[0];
    input.value = "";
    if (!file) return;
    if (file.size > 1048576) throw new Error("配合文件超过 1 MiB。");
    const saved = JSON.parse(await file.text());
    documentContext();
    if (!stamp.path || typeof saved?.documentPath !== "string" || normalPath(stamp.path) !== normalPath(saved.documentPath)) {
      throw new Error("请先在 Plasticity 中打开该文件对应的 .plasticity 模型。");
    }
    project = host.resolveAssembly(saved, true);
    active = "";
    draftFromRecord();
    setStatus(`已读取 ${project.mates.length} 项配合。点击「重算装配」应用。`);
  }));

  get("launcher").addEventListener("click", () => collapse(false));
  get("close").addEventListener("click", () => collapse(true));
  element.addEventListener("pl-mspd-open", () => collapse(false));
  for (const event of ["pointerdown", "pointerup", "click", "keydown", "keyup", "wheel", "contextmenu"]) {
    shadow.addEventListener(event, (input) => input.stopPropagation());
  }
  setStatus("在视窗中选取参照，依次捕获基准和移动零件，再应用配合。");
  render();
  return "装配面板已打开";
}

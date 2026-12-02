/** Mount the fastener command and its parameter form inside the modeling window. */
export function mountFastenerPanel(catalog, submit, unload) {
  const id = "pl-mspd-fastener-command";
  if (document.getElementById(id)) throw new Error("此窗口已加载紧固件命令。");
  const element = document.createElement("div");
  element.id = id;
  const ui = element.attachShadow({ mode: "open" });
  ui.innerHTML = `
    <style>
      :host { position:fixed; right:18px; bottom:56px; z-index:8500; display:grid; justify-items:end;
              gap:8px; color:#e8edf1; font:13px/1.4 system-ui,"Microsoft YaHei",sans-serif; color-scheme:dark; }
      * { box-sizing:border-box; }
      [hidden] { display:none !important; }
      button, select, input { color:inherit; background:#272b33; border:1px solid #47505c;
                             border-radius:5px; font:inherit; min-height:30px; padding:4px 8px; }
      button { cursor:pointer; }
      button:hover:enabled { background:#343c47; }
      button:focus-visible, select:focus-visible, input:focus-visible { outline:2px solid #64c9ce; outline-offset:2px; }
      button:disabled { opacity:.62; cursor:default; }
      #launcher { min-height:32px; padding:4px 13px; box-shadow:0 2px 10px #0006; }
      #panel { width:min(340px,calc(100vw - 36px)); max-height:calc(100vh - 120px); overflow:auto;
               background:#1c2026; border:1px solid #3e4853; border-radius:8px; box-shadow:0 8px 28px #0007; }
      header { display:flex; justify-content:space-between; align-items:center; padding:10px 12px;
               border-bottom:1px solid #38404b; }
      header button { border:0; min-height:24px; background:transparent; }
      form { padding:10px 12px 12px; }
      fieldset { border:0; padding:0; margin:0; min-width:0; display:grid; gap:7px; }
      label { display:grid; grid-template-columns:7.5em minmax(0,1fr); gap:8px; align-items:center; }
      select, input { width:100%; min-width:0; }
      #generate { width:100%; margin-top:12px; background:#247177; border-color:#39888e; }
      #generate:hover:enabled { background:#29838b; }
      #status { display:block; min-height:2.8em; margin-top:8px; color:#bac7cf; overflow-wrap:anywhere; }
      #status.error { color:#ffb1a6; }
    </style>
    <button id="launcher" type="button" aria-controls="panel" aria-expanded="false">紧固件</button>
    <section id="panel" hidden aria-label="紧固件">
      <header><strong>生成紧固件</strong><button id="close" type="button">关闭插件</button></header>
      <form id="form">
        <fieldset id="fields">
          <label>类型 <select id="kind"></select></label>
          <label>规格 <select id="size"></select></label>
          <label id="diameterRow" hidden>直径（mm） <input id="diameter" type="number" min="0" step="any" value="6" required></label>
          <label id="pitchRow" hidden>螺距（mm） <input id="pitch" type="number" min="0" step="any" value="1" required></label>
          <label id="lengthRow"><span id="lengthLabel">长度（mm）</span> <input id="length" type="number" min="0" step="any" value="20" required></label>
          <label id="detailRow">螺纹细节 <select id="detail"><option value="helical">真实螺旋牙</option><option value="smooth">简化</option></select></label>
          <label id="handRow">旋向 <select id="hand"><option value="right">右旋</option><option value="left">左旋</option></select></label>
          <label id="allowanceRow" hidden>径向单边补偿（mm） <input id="allowance" type="number" min="0" step="any" value="0" required></label>
        </fieldset>
        <button id="generate" type="submit">生成到当前文档</button>
        <output id="status" role="status" aria-live="polite">默认规格为 M6 × 20。</output>
      </form>
    </section>`;

  const get = (name) => ui.getElementById(name);
  const kind = get("kind");
  const size = get("size");
  const detail = get("detail");
  const launcher = get("launcher");
  const panel = get("panel");
  const number = (name) => get(name).valueAsNumber;
  let working = false;

  function visible(name, show) {
    get(`${name}Row`).hidden = !show;
    get(name).disabled = !show;
  }

  function refresh(updateSizes = false) {
    const part = catalog[kind.value];
    if (updateSizes) {
      const previousSize = size.value || "M6";
      size.replaceChildren(...part.sizes.map((item) => new Option(item === "custom" ? "自定义" : item, item)));
      size.value = part.sizes.includes(previousSize) ? previousSize
        : part.sizes.includes("M6") ? "M6" : part.sizes[0];
    }
    const custom = size.value === "custom";
    visible("diameter", custom);
    visible("pitch", custom);
    visible("length", part.length);
    visible("detail", part.detail);
    visible("hand", part.hand && (!part.detail || detail.value === "helical"));
    visible("allowance", part.allowance);
    get("lengthLabel").textContent = part.lengthLabel;
  }

  function show(open) {
    panel.hidden = !open;
    launcher.setAttribute("aria-expanded", String(open));
    if (open) kind.focus();
    else launcher.focus();
  }

  kind.replaceChildren(...Object.entries(catalog).map(([value, part]) => new Option(part.label, value)));
  kind.value = "socket-cap";
  refresh(true);
  launcher.addEventListener("click", () => show(panel.hidden));
  get("close").addEventListener("click", unload);
  kind.addEventListener("change", () => refresh(true));
  size.addEventListener("change", () => refresh());
  detail.addEventListener("change", () => refresh());
  get("form").addEventListener("submit", (event) => {
    event.preventDefault();
    if (working) return;
    const part = catalog[kind.value];
    const request = { kind: kind.value, size: size.value };
    if (part.length) request.length = number("length");
    if (part.detail) request.detail = detail.value;
    if (!get("hand").disabled) request.hand = get("hand").value;
    if (part.allowance) request.allowance = number("allowance");
    if (size.value === "custom") {
      request.diameter = number("diameter");
      request.pitch = number("pitch");
    }
    submit(request);
  });
  for (const event of ["pointerdown", "pointerup", "click", "keydown", "keyup", "wheel"]) {
    element.addEventListener(event, (message) => {
      const tag = message.composedPath()[0]?.tagName;
      if (message.ctrlKey && message.key?.toLowerCase() === "z" && !["INPUT", "SELECT"].includes(tag)) return;
      message.stopPropagation();
      if (event === "keydown" && message.key === "Escape" && !panel.hidden) show(false);
    });
  }
  document.body.append(element);

  return {
    busy(value) {
      working = value;
      get("fields").disabled = value;
      get("generate").disabled = value;
      get("close").disabled = value;
    },
    status(message, error = false) {
      const output = get("status");
      output.textContent = message;
      output.classList.toggle("error", error);
    },
    remove() { element.remove(); },
  };
}

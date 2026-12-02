(() => {
  "use strict";

  const loaded = Symbol.for("pl-mspd.favorites-reorder");
  if (window[loaded]) return;
  window[loaded] = true;

  const activationSuffix = ".plfavorites.json";
  const orderFileName = "pl-mspd-favorites-order.json";
  const maxFavorites = 1000;
  const commandId = /^[a-z][\w-]*(?::[\w.-]+)+$/i;
  const buttonSelector = 'button, [role="button"]';
  let enabled = false;
  let statusTimer;

  function showStatus(message) {
    const status = document.getElementById("pl-mspd-favorites-status") ?? document.createElement("div");
    status.id = "pl-mspd-favorites-status";
    status.setAttribute("role", "status");
    status.style.cssText = "position:fixed;bottom:56px;left:50%;transform:translateX(-50%);"
      + "padding:8px 12px;border:1px solid #50565f;background:#20252c;color:#fff;border-radius:6px;"
      + "font:13px system-ui,sans-serif;pointer-events:none;z-index:2147483647;max-width:90vw;width:max-content;";
    status.textContent = message;
    (document.querySelector("dialog[open]") ?? document.body).append(status);
    clearTimeout(statusTimer);
    statusTimer = setTimeout(() => status.remove(), 3500);
  }

  function createOrderStore() {
    // The 26.1.3 renderer already runs with Node integration.
    const fs = require("node:fs");
    const path = require("node:path");
    const { homedir } = require("node:os");
    const { randomUUID } = require("node:crypto");
    const directory = path.join(homedir(), ".plasticity");
    const filename = path.join(directory, orderFileName);

    return {
      read() {
        try {
          const data = JSON.parse(fs.readFileSync(filename, "utf8"));
          if (data?.version !== 1 || !Array.isArray(data.order) || data.order.length > maxFavorites) return [];
          return [...new Set(data.order.filter((key) => typeof key === "string" && key.length > 0 && key.length <= 320))];
        } catch (error) {
          if (error.code === "ENOENT" || error instanceof SyntaxError) return [];
          throw error;
        }
      },
      write(order) {
        const temporary = `${filename}.${randomUUID()}.tmp`;
        fs.mkdirSync(directory, { recursive: true });
        try {
          fs.writeFileSync(temporary, JSON.stringify({ version: 1, order }, null, 2) + "\n", { flag: "wx" });
          fs.renameSync(temporary, filename);
        } catch (error) {
          try { fs.unlinkSync(temporary); } catch { /* The temporary file may never have been created. */ }
          throw error;
        }
      },
    };
  }

  function getFavoriteKey(element, button, shelf) {
    for (const node of [element, button]) {
      for (const attribute of ["data-command-id", "data-command", "command"]) {
        const value = node.getAttribute(attribute);
        if (value && value.length <= 300 && commandId.test(value)) return `command/${value}`;
      }
    }

    // Read the React item's command key for icon-only favorites when available.
    const fiberProperty = Object.keys(button).find((key) => key.startsWith("__reactFiber$"));
    let fiber = fiberProperty && button[fiberProperty];
    let tooltip;
    for (let depth = 0; fiber && fiber.stateNode !== shelf && depth < 16; depth++, fiber = fiber.return) {
      const props = fiber.memoizedProps;
      const item = props?.item;
      const id = [fiber.key, props?.identifier, props?.commandId, props?.command, props?.favorite, item?.identifier, item?.command, item?.id]
        .find((value) => typeof value === "string" && value.length <= 300 && commandId.test(value));
      if (id) return `command/${id}`;
      tooltip ??= [props?.label, props?.text, props?.content, item?.label, item?.name]
        .find((value) => typeof value === "string" && value.trim());
    }

    const label = [button.getAttribute("aria-label"), button.title, element.title, tooltip, button.textContent]
      .find((value) => typeof value === "string" && value.trim());
    if (label && label.trim().length <= 300) return `label/${label.trim()}`;

    const shapes = button.querySelectorAll("svg path[d], svg polygon[points], svg polyline[points]");
    if (!shapes.length) return null;
    // Geometry is a last resort for an unlabelled icon. Duplicate icons make
    // the shelf ambiguous and are rejected by the shelf adapter below.
    let hash = 2166136261;
    for (const shape of shapes) {
      for (const character of (shape.getAttribute("d") ?? shape.getAttribute("points")) + "|") {
        hash = Math.imul(hash ^ character.charCodeAt(0), 16777619);
      }
    }
    return `icon/${(hash >>> 0).toString(16)}`;
  }

  function readShelf() {
    // 26.1.3 uses this auto-fit grid in the F command palette for favorites.
    // Match its inline template as well as its classes to avoid other grids.
    const grids = [...document.querySelectorAll('div.grid.w-full[style*="grid-template-columns"]')];
    const shelves = grids.filter((grid) => grid.classList.contains("gap-0.5")
      && grid.style.gridTemplateColumns.replace(/\s/g, "").startsWith("repeat(auto-fit,minmax(min(40px,")
      && grid.getClientRects().length);
    if (shelves.length !== 1) return null;

    const [shelf] = shelves;
    const items = [];
    const keys = new Set();
    for (const element of shelf.children) {
      const buttons = element.matches(buttonSelector) ? [element] : element.querySelectorAll(buttonSelector);
      if (buttons.length !== 1) return null;
      const key = getFavoriteKey(element, buttons[0], shelf);
      if (!key || keys.has(key) || items.length === maxFavorites) return null;
      keys.add(key);
      items.push({ element, key });
    }
    return { shelf, items };
  }

  function insertionAt(layout, x, y) {
    const bounds = layout.shelf.getBoundingClientRect();
    const slack = 6;
    if (x < bounds.left - slack || x > bounds.right + slack || y < bounds.top - slack || y > bounds.bottom + slack) return null;

    const rtl = getComputedStyle(layout.shelf).direction === "rtl";
    const cells = layout.items.map(({ element }) => {
      const rect = element.getBoundingClientRect();
      return { element, centerX: (rect.left + rect.right) / 2, centerY: (rect.top + rect.bottom) / 2 };
    });
    const closest = cells.reduce((best, cell) => Math.abs(cell.centerY - y) < Math.abs(best.centerY - y) ? cell : best);
    const row = cells.filter((cell) => Math.abs(cell.centerY - closest.centerY) < 4);
    const next = row.find((cell) => rtl ? x > cell.centerX : x < cell.centerX);
    const anchor = next ?? row.at(-1);
    return {
      element: anchor.element,
      side: Boolean(next) === rtl ? "right" : "left",
      slot: cells.indexOf(anchor) + (next ? 0 : 1),
    };
  }

  function enableSorting(store) {
    let order = store.read();
    let layout = null;
    let originals = new Map();
    let drag = null;
    let blockedClick = null;
    let frame = 0;

    const style = document.createElement("style");
    style.textContent = `
      [data-pl-mspd-favorite-dragging] { opacity: .55 !important; cursor: grabbing !important; }
      [data-pl-mspd-favorite-insert] {
        outline: 2px solid #65adff;
        outline-offset: -2px;
        box-shadow: inset var(--pl-mspd-insert-line) 0 #65adff !important;
      }
      [data-pl-mspd-favorite-insert="left"] { --pl-mspd-insert-line: 4px 0; }
      [data-pl-mspd-favorite-insert="right"] { --pl-mspd-insert-line: -4px 0; }
    `;
    document.head.append(style);

    function clearInsertion() {
      drag?.marker?.removeAttribute("data-pl-mspd-favorite-insert");
    }

    function endGesture() {
      if (!drag) return;
      if (drag.moving) blockedClick = drag.pointerId;
      clearInsertion();
      drag.element.removeAttribute("data-pl-mspd-favorite-dragging");
      if (drag.shelf.hasPointerCapture(drag.pointerId)) drag.shelf.releasePointerCapture(drag.pointerId);
      drag = null;
    }

    function syncShelf() {
      const native = readShelf();
      const items = native?.items ?? [];
      const rank = new Map(order.map((key, index) => [key, index]));
      items.sort((a, b) => (rank.get(a.key) ?? order.length) - (rank.get(b.key) ?? order.length));
      const sameItems = native?.shelf === layout?.shelf && items.length === layout?.items.length
        && items.every((item, index) => item.element === layout.items[index].element && item.key === layout.items[index].key);
      if (sameItems) return;
      endGesture();
      const nextOriginals = new Map();
      items.forEach(({ element }, index) => {
        nextOriginals.set(element, originals.get(element) ?? element.style.order);
        element.style.order = String(index);
      });
      for (const [element, original] of originals) {
        if (!nextOriginals.has(element)) element.style.order = original;
      }
      originals = nextOriginals;
      layout = native;
    }

    function scheduleSync() {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        syncShelf();
      });
    }

    const observer = new MutationObserver(scheduleSync);
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["open", "hidden"] });
    window.addEventListener("resize", scheduleSync);
    window.addEventListener("focus", () => {
      try { order = store.read(); } catch { /* Continue with the order already shown in this window. */ }
      scheduleSync();
    });
    syncShelf();

    window.addEventListener("pointerdown", (event) => {
      if (event.isPrimary) blockedClick = null;
      if (!event.isPrimary || event.button !== 0 || drag || !(event.target instanceof Element)) return;
      syncShelf();
      if (!layout || layout.items.length < 2) return;
      const index = layout.items.findIndex(({ element }) => element.contains(event.target));
      if (index < 0) return;
      drag = { index, element: layout.items[index].element, shelf: layout.shelf, pointerId: event.pointerId,
        x: event.clientX, y: event.clientY, moving: false, marker: null };
    }, true);

    window.addEventListener("pointermove", (event) => {
      if (event.pointerId !== drag?.pointerId) return;
      if ((event.buttons & 1) === 0) { endGesture(); return; }
      if (!drag.moving) {
        if (Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < 6) return;
        drag.moving = true;
        drag.element.setAttribute("data-pl-mspd-favorite-dragging", "");
        if (drag.shelf.isConnected) drag.shelf.setPointerCapture(event.pointerId);
      }
      event.preventDefault();
      event.stopPropagation();
      clearInsertion();
      const insertion = insertionAt(layout, event.clientX, event.clientY);
      drag.marker = null;
      if (insertion && insertion.slot !== drag.index && insertion.slot !== drag.index + 1) {
        drag.marker = insertion.element;
        drag.marker.setAttribute("data-pl-mspd-favorite-insert", insertion.side);
      }
    }, true);

    window.addEventListener("pointerup", (event) => {
      if (event.pointerId !== drag?.pointerId) return;
      const { index, moving } = drag;
      if (!moving) { endGesture(); return; }
      event.preventDefault();
      event.stopPropagation();
      const insertion = insertionAt(layout, event.clientX, event.clientY);
      endGesture();
      if (!insertion || insertion.slot === index || insertion.slot === index + 1) return;

      const next = layout.items.map(({ key }) => key);
      const [moved] = next.splice(index, 1);
      const destination = insertion.slot - Number(insertion.slot > index);
      next.splice(destination, 0, moved);
      try {
        store.write(next);
      } catch (error) {
        console.warn("PL-Mspd: could not save the favorites order", error);
        showStatus("收藏排序未保存，请检查 Plasticity 设置目录的写入权限后重试。");
        return;
      }
      order = next;
      syncShelf();
    }, true);

    window.addEventListener("click", (event) => {
      if (blockedClick === null || event.detail === 0 || (event.pointerId > 0 && event.pointerId !== blockedClick)) return;
      blockedClick = null;
      event.preventDefault();
      event.stopImmediatePropagation();
    }, true);
    window.addEventListener("dragstart", (event) => {
      if (drag?.element.contains(event.target)) event.preventDefault();
    }, true);
    window.addEventListener("keydown", (event) => {
      if (event.key !== "Escape" || !drag?.moving) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      endGesture();
    }, true);
    window.addEventListener("pointercancel", (event) => {
      if (event.pointerId === drag?.pointerId) endGesture();
    }, true);
    window.addEventListener("blur", endGesture);
  }

  // Chromium protects filenames until drop. Let Plasticity process dragover
  // first, and consume only a single, explicitly named activation manifest.
  window.addEventListener("dragover", (event) => {
    if (!event.defaultPrevented && event.dataTransfer?.types.includes("Files")) event.preventDefault();
  });
  window.addEventListener("drop", async (event) => {
    const files = event.dataTransfer?.files;
    if (files?.length !== 1 || !files[0].name.toLowerCase().endsWith(activationSuffix)) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    const [file] = files;
    try {
      if (file.size > 512) throw new Error("Activation file is too large");
      const manifest = JSON.parse(await file.text());
      if (manifest?.plugin !== "pl-mspd/favorites-reorder" || manifest.version !== 1) throw new Error("Invalid activation file");
    } catch {
      showStatus("启用文件无效，请使用插件包中的 Enable-Favorites-Reorder.plfavorites.json。");
      return;
    }

    if (enabled) { showStatus("本窗口已启用收藏排序。按 F 打开收藏栏。"); return; }
    try {
      enableSorting(createOrderStore());
      enabled = true;
      showStatus("收藏排序已启用。按 F 打开收藏栏，拖动图标即可排序。");
    } catch (error) {
      console.warn("PL-Mspd: could not enable favorites reordering", error);
      showStatus("无法启用收藏排序，请确认 Plasticity 版本及设置目录权限。");
    }
  }, true);
})();

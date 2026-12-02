const { deepEqual, equal, match } = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { after, before, test } = require("node:test");
const { chromium } = require("playwright");

const script = readFileSync(join(__dirname, "../favorites-reorder.js"), "utf8");
const manifest = readFileSync(join(__dirname, "../Enable-Favorites-Reorder.plfavorites.json"), "utf8");
const file = "Enable-Favorites-Reorder.plfavorites.json";
let browser;

before(async () => {
  browser = await chromium.launch({ executablePath: process.env.PL_MSPD_CHROMIUM });
});
after(async () => browser?.close());

async function fixture(t, saved) {
  const page = await browser.newPage();
  t.after(() => page.close());
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  t.after(() => deepEqual(errors, []));
  await page.setContent('<main id="root"><dialog id="palette"><input type="search"><div id="items"></div></dialog></main>');
  await page.evaluate((saved) => {
    const filename = "/profile/.plasticity/pl-mspd-favorites-order.json";
    const files = new Map(saved ? [[filename, JSON.stringify(saved)]] : []);
    const events = { click: [], context: [], nativeDrop: [], failWrite: false };
    let tempId = 0;
    const fs = {
      mkdirSync() {},
      readFileSync(path) {
        if (!files.has(path)) throw Object.assign(new Error("Missing"), { code: "ENOENT" });
        return files.get(path);
      },
      writeFileSync(path, data) { files.set(path, data); },
      renameSync(from, to) {
        if (events.failWrite) throw new Error("Write failed");
        files.set(to, files.get(from));
        files.delete(from);
      },
      unlinkSync(path) { files.delete(path); },
    };
    window.require = (name) => ({
      "node:fs": fs,
      "node:os": { homedir: () => "/profile" },
      "node:path": { join: (...parts) => parts.join("/") },
      "node:crypto": { randomUUID: () => `temp-${++tempId}` },
    }[name]);
    window.host = { events, saved: () => JSON.parse(files.get(filename) ?? "null"), tempCount: () => [...files.keys()].filter((path) => path.endsWith(".tmp")).length };
    window.openPalette = (ids, width = 280) => {
      const dialog = document.getElementById("palette");
      const grid = document.createElement("div");
      grid.className = "grid gap-0.5 w-full";
      grid.style.cssText = `display:grid;gap:2px;width:${width}px;grid-template-columns:repeat(auto-fit, minmax(min(40px, 100%/3), 1fr));`;
      for (const [index, id] of ids.entries()) {
        const button = document.createElement("button");
        button.style.cssText = "width:100%;height:34px;";
        button.setAttribute("data-testid", id);
        if (index % 2 === 0) button.dataset.command = `command:${id}`;
        else {
          // The renderer may expose the command only on the React component.
          button.__reactFiber$fixture = { memoizedProps: {}, return: { key: `command:${id}`, stateNode: null } };
        }
        button.textContent = id;
        button.addEventListener("click", () => events.click.push(id));
        button.addEventListener("contextmenu", (event) => { event.preventDefault(); events.context.push(id); });
        const tile = document.createElement("div");
        tile.append(button);
        grid.append(tile);
      }
      document.getElementById("items").replaceChildren(grid);
      if (!dialog.open) dialog.showModal();
    };
    // Native drop handlers live below the activation handler on the viewport.
    document.addEventListener("drop", (event) => events.nativeDrop.push([...event.dataTransfer.files].map(({ name }) => name)));
    window.openPalette(["box", "line", "fillet", "move"]);
  }, saved);
  await page.addScriptTag({ content: script });
  return page;
}

function drop(page, files) {
  return page.evaluate((files) => {
    const transfer = new DataTransfer();
    for (const [name, content] of files) transfer.items.add(new File([content], name));
    document.getElementById("palette").dispatchEvent(new DragEvent("drop", { dataTransfer: transfer, bubbles: true, cancelable: true }));
  }, files);
}

async function activate(page) {
  await drop(page, [[file, manifest]]);
  await page.locator("#pl-mspd-favorites-status").filter({ hasText: "已启用" }).waitFor();
}

function visibleOrder(page) {
  return page.locator("[data-testid]").evaluateAll((buttons) => buttons
    .map((button) => ({ id: button.getAttribute("data-testid"), x: button.offsetLeft, y: button.offsetTop }))
    .sort((a, b) => a.y - b.y || a.x - b.x).map(({ id }) => id));
}

async function startDrag(page, from, target, side = "right") {
  const source = await page.getByTestId(from).boundingBox();
  const destination = await page.getByTestId(target).boundingBox();
  await page.mouse.move(source.x + source.width / 2, source.y + source.height / 2);
  await page.mouse.down();
  await page.mouse.move(destination.x + destination.width * (side === "left" ? 0.15 : 0.85), destination.y + destination.height / 2, { steps: 6 });
}

function savedOrder(page) { return page.evaluate(() => window.host.saved()); }

test("keeps native file drops and accepts only the activation manifest", async (t) => {
  const page = await fixture(t);
  const nativeFiles = [["cube.step", "step"], ["menu.radial.json", "{}"], ["example.js", "ignored"]];
  for (const item of nativeFiles) await drop(page, [item]);
  await drop(page, [[file, manifest], nativeFiles[0]]);
  await drop(page, [[file, 'window.untrustedCodeRan = true']]);
  await page.locator("#pl-mspd-favorites-status").filter({ hasText: "无效" }).waitFor();
  await startDrag(page, "box", "fillet");
  await page.mouse.up();
  deepEqual(await visibleOrder(page), ["box", "line", "fillet", "move"]);
  equal(await page.evaluate(() => window.untrustedCodeRan), undefined);
  deepEqual(await page.evaluate(() => window.host.events.nativeDrop), [["cube.step"], ["menu.radial.json"], ["example.js"], [file, "cube.step"]]);
  await activate(page);
  await activate(page);
  equal(await savedOrder(page), null);
});

test("reorders native tiles without executing their commands during a drag", async (t) => {
  const page = await fixture(t);
  await activate(page);
  await startDrag(page, "box", "fillet");
  equal(await page.locator('[data-pl-mspd-favorite-insert="left"] [data-testid="move"]').count(), 1);
  await page.mouse.up();
  deepEqual(await visibleOrder(page), ["line", "fillet", "box", "move"]);
  deepEqual(await savedOrder(page), { version: 1, order: ["command/command:line", "command/command:fillet", "command/command:box", "command/command:move"] });
  deepEqual(await page.evaluate(() => window.host.events.click), []);
  deepEqual(await page.locator("[data-testid]").evaluateAll((nodes) => nodes.map((node) => node.getAttribute("data-testid"))), ["box", "line", "fillet", "move"]);
  await page.getByTestId("line").click();
  await page.getByTestId("box").click({ button: "right" });
  deepEqual(await page.evaluate(() => [window.host.events.click, window.host.events.context]), [["line"], ["box"]]);
  await startDrag(page, "move", "line", "left");
  await page.mouse.up();
  deepEqual(await visibleOrder(page), ["move", "line", "fillet", "box"]);
});

test("restores the saved order only on activation and reapplies it to a rebuilt palette", async (t) => {
  const saved = { version: 1, order: ["command/command:fillet", "command/command:move", "command/command:box", "command/command:line"] };
  const page = await fixture(t, saved);
  deepEqual(await visibleOrder(page), ["box", "line", "fillet", "move"]);
  await activate(page);
  deepEqual(await visibleOrder(page), ["fillet", "move", "box", "line"]);
  await page.evaluate(() => {
    document.getElementById("palette").close();
    window.openPalette(["box", "fillet", "move", "loft"]);
  });
  await page.waitForFunction(() => document.querySelector('[data-testid="fillet"]').parentElement.style.order === "0");
  deepEqual(await visibleOrder(page), ["fillet", "move", "box", "loft"]);
});

test("moves across rows and cancels on Escape or release outside the shelf", async (t) => {
  const page = await fixture(t);
  await page.evaluate(() => window.openPalette(["a", "b", "c", "d", "e", "f", "g", "h"], 177));
  await activate(page);
  await startDrag(page, "a", "h");
  await page.keyboard.press("Escape");
  await page.mouse.up();
  equal(await page.locator("dialog").evaluate((dialog) => dialog.open), true);
  equal(await savedOrder(page), null);
  await startDrag(page, "a", "h");
  await page.mouse.move(0, 0);
  await page.mouse.up();
  equal(await savedOrder(page), null);
  await startDrag(page, "a", "h");
  await page.mouse.up();
  deepEqual(await visibleOrder(page), ["b", "c", "d", "e", "f", "g", "h", "a"]);
});

test("keeps the displayed order when saving fails and permits a retry", async (t) => {
  const page = await fixture(t);
  await activate(page);
  await page.evaluate(() => { window.host.events.failWrite = true; });
  await startDrag(page, "box", "move");
  await page.mouse.up();
  match(await page.locator("#pl-mspd-favorites-status").textContent(), /未保存/);
  equal(await page.evaluate(() => window.host.tempCount()), 0);
  deepEqual(await visibleOrder(page), ["box", "line", "fillet", "move"]);
  await page.evaluate(() => { window.host.events.failWrite = false; });
  await startDrag(page, "box", "move");
  await page.mouse.up();
  deepEqual(await visibleOrder(page), ["line", "fillet", "move", "box"]);
});

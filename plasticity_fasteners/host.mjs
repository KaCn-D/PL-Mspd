/** Runs inside the Plasticity 26.1.3 renderer. */
export function createFastenerHost(editor, ImportCommand, ExchangeImportFactory, catalog, mountPanel) {
  if (!editor.document || !editor.executor || typeof editor.exec !== "function"
      || !editor.geo?.geometryModel?.[Symbol.iterator] || typeof editor.db?.lookupStableId !== "function"
      || typeof ImportCommand !== "function" || typeof ExchangeImportFactory !== "function") {
    throw new Error("当前窗口缺少紧固件插件需要的 26.1.3 导入接口。");
  }

  let active;
  let waiter;
  let disposed = false;

  function documentStamp() {
    const history = editor.history;
    return [
      editor.document, editor.document._filename, history,
      history?.undoStack?.length, history?.undoStack?.[0], history?.undoStack?.at(-1),
      history?.redoStack?.length, history?.redoStack?.at(-1),
    ];
  }

  function requireIdle() {
    if (editor.executor.isBusy) throw new Error("请先完成当前 Plasticity 建模命令。");
    if (editor.backup?.isBusy) throw new Error("当前文档正在备份，完成后可再次生成。");
  }

  function requireOrigin(job) {
    const current = documentStamp();
    if (disposed || job.stamp.some((value, index) => value !== current[index])) {
      throw new Error("生成期间文档或建模历史已变化，请在目标文档中重新生成。");
    }
  }

  const panel = mountPanel(catalog, (parameters) => {
    if (active || disposed) return;
    try { requireIdle(); }
    catch (error) { panel.status(error.message, true); return; }
    active = { parameters, stamp: documentStamp(), dispatched: false };
    panel.busy(true);
    panel.status("正在生成实体…");
    if (waiter) {
      const resolve = waiter;
      waiter = undefined;
      active.dispatched = true;
      resolve(parameters);
    }
  }, dispose);

  function solidIds() {
    const ids = new Set();
    for (const [version, item] of editor.geo.geometryModel) {
      if (item.view?.constructor?.name !== "Solid") continue;
      const id = editor.db.lookupStableId(version);
      if (id != null) ids.add(id);
    }
    return ids;
  }

  function complete(message, error = false) {
    active = undefined;
    panel.busy(false);
    panel.status(message, error);
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    panel.remove();
    if (waiter) waiter(null);
    waiter = undefined;
  }

  return {
    nextRequest() {
      if (disposed) return null;
      if (active && !active.dispatched) {
        active.dispatched = true;
        return active.parameters;
      }
      if (waiter || active) throw new Error("已有紧固件生成请求正在处理。");
      return new Promise((resolve) => { waiter = resolve; });
    },

    async appendStep(path) {
      const job = active;
      if (!job?.dispatched) throw new Error("生成请求已失效。");
      requireOrigin(job);
      requireIdle();
      panel.status("正在追加到当前文档…");

      const before = solidIds();
      const command = new ImportCommand(editor);
      command.remember = false;
      let ran = false;
      let failure;
      command.execute = async function () {
        ran = true;
        try {
          requireOrigin(job);
          const factory = new ExchangeImportFactory(editor).resource(this);
          factory.filePath = path;
          await factory.commit();
        } catch (error) {
          failure = error;
          throw error;
        }
      };
      await editor.exec(command);
      if (failure) throw failure;
      if (!ran) throw new Error("Plasticity 未执行追加命令，请重启该会话后重试。");

      const added = [...solidIds()].filter((id) => !before.has(id)).length;
      if (added !== 1) {
        throw new Error(`Plasticity 新增了 ${added} 个 Solid，预期为 1 个。请检查此次追加结果。`);
      }
      complete("已添加 1 个实体。可在 Plasticity 中按 Ctrl+Z 撤销。");
      return added;
    },

    failed(message) { complete(message, true); },

    dispose,
  };
}

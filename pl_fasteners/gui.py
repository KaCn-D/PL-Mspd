"""Windows-first desktop form for exporting a fastener to Plasticity."""

import os
from pathlib import Path
from queue import Empty, SimpleQueue
from threading import Thread
import tkinter as tk
from tkinter import filedialog, messagebox, ttk

from .catalog import PART_TYPES, THREAD_SIZES, PartRequest


_LABEL_TO_KIND = {part.label: kind for kind, part in PART_TYPES.items()}
_DETAIL = {"真实螺旋牙": "helical", "光杆 / 简化": "smooth"}
_HAND = {"右旋": "right", "左旋": "left"}
_CUSTOM = "自定义直径和螺距"


class FastenerWindow:
    def __init__(self, root: tk.Tk) -> None:
        self.root = root
        self.result: SimpleQueue[Path | Exception] = SimpleQueue()
        self.busy = False
        self.last_export: Path | None = None
        root.title("Plasticity 紧固件生成器")
        root.minsize(490, 310)
        root.columnconfigure(0, weight=1)

        self.kind = tk.StringVar(value=PART_TYPES["socket-cap"].label)
        self.size = tk.StringVar(value="M6")
        self.length = tk.StringVar(value="20")
        self.detail = tk.StringVar(value="真实螺旋牙")
        self.hand = tk.StringVar(value="右旋")
        self.allowance = tk.StringVar(value="0")
        self.diameter = tk.StringVar(value="6")
        self.pitch = tk.StringVar(value="1")
        self.summary = tk.StringVar()
        self.status = tk.StringVar(value="导出 STEP 后，在 Plasticity 中选择「导入/追加」。")

        form = ttk.Frame(root, padding=(20, 20, 20, 16))
        form.grid(sticky="nsew")
        form.columnconfigure(1, weight=1)
        kind_box = ttk.Combobox(form, textvariable=self.kind, values=tuple(_LABEL_TO_KIND),
                                state="readonly", width=34)
        self.size_box = ttk.Combobox(form, textvariable=self.size, state="readonly")
        form_fields = (
            ("零件类型", kind_box),
            ("规格", self.size_box),
            ("公称直径 (mm)", ttk.Entry(form, textvariable=self.diameter)),
            ("螺距 (mm)", ttk.Entry(form, textvariable=self.pitch)),
            ("长度 (mm)", ttk.Entry(form, textvariable=self.length)),
            ("螺纹细节", ttk.Combobox(form, textvariable=self.detail, values=tuple(_DETAIL),
                                    state="readonly")),
            ("旋向", ttk.Combobox(form, textvariable=self.hand, values=tuple(_HAND),
                                state="readonly")),
            ("单边径向补偿 (mm)", ttk.Entry(form, textvariable=self.allowance)),
        )
        self.fields: dict[str, tuple[ttk.Label, ttk.Widget]] = {}
        for row, (label, widget) in enumerate(form_fields):
            caption = ttk.Label(form, text=label)
            caption.grid(row=row, column=0, sticky="w", padx=(0, 14), pady=5)
            widget.grid(row=row, column=1, sticky="ew", pady=5)
            self.fields[label] = caption, widget

        ttk.Label(form, textvariable=self.summary, wraplength=440).grid(
            row=8, column=0, columnspan=2, sticky="w", pady=(7, 9)
        )
        actions = ttk.Frame(form)
        actions.grid(row=9, column=0, columnspan=2, sticky="w")
        self.generate = ttk.Button(actions, text="生成 STEP…", command=self._export)
        self.generate.grid(row=0, column=0)
        self.copy_path = ttk.Button(actions, text="复制路径", command=self._copy_path,
                                   state="disabled")
        self.copy_path.grid(row=0, column=1, padx=(8, 0))
        ttk.Label(form, textvariable=self.status, wraplength=440).grid(
            row=10, column=0, columnspan=2, sticky="w", pady=(12, 0)
        )
        kind_box.bind("<<ComboboxSelected>>", self._refresh)
        self.size_box.bind("<<ComboboxSelected>>", self._refresh)
        self.fields["螺纹细节"][1].bind("<<ComboboxSelected>>", self._refresh)
        root.protocol("WM_DELETE_WINDOW", self._close)
        self._refresh()

    def _show(self, name: str, visible: bool) -> None:
        for widget in self.fields[name]:
            if visible:
                widget.grid()
            else:
                widget.grid_remove()

    def _refresh(self, _event: tk.Event | None = None) -> None:
        kind = _LABEL_TO_KIND[self.kind.get()]
        part = PART_TYPES[kind]
        options = tuple(_CUSTOM if size == "custom" else size for size in part.sizes)
        self.size_box.configure(values=options)
        if self.size.get() not in options:
            self.size.set("M6" if "M6" in options else options[0])
        custom = self.size.get() == _CUSTOM
        self._show("公称直径 (mm)", custom)
        self._show("螺距 (mm)", custom)
        self._show("长度 (mm)", part.has_length)
        self._show("螺纹细节", part.has_detail_choice)
        self._show("旋向", kind == "thread-cutter" or (
            part.has_detail_choice and _DETAIL[self.detail.get()] == "helical"
        ))
        self._show("单边径向补偿 (mm)", part.accepts_allowance)
        length_label = {
            "countersunk": "总长 (mm，含头)",
            "phillips-flat": "总长 (mm，含头)",
        }.get(kind, "刀具深度 (mm)" if part.accepts_allowance else "长度 (mm)")
        self.fields["长度 (mm)"][0].configure(text=length_label)

        thread = THREAD_SIZES.get(self.size.get())
        if part.accepts_allowance:
            hint = "刀具沿 −Z 生成。直径增加量为单边径向补偿的两倍。"
        elif part.family == "washer":
            hint = "内孔、外径和厚度由垫圈规格确定。"
        elif thread is None:
            hint = "自定义规格采用 60° 单线牙型，长度和螺距均使用 mm。"
        else:
            hint = f"公称直径 {thread.diameter:g} mm，螺距 {thread.pitch:.4g} mm"
        self.summary.set(hint)

    def _request(self) -> PartRequest:
        kind = _LABEL_TO_KIND[self.kind.get()]
        part = PART_TYPES[kind]
        custom = self.size.get() == _CUSTOM
        return PartRequest(
            kind=kind,
            size="custom" if custom else self.size.get(),
            length=float(self.length.get()) if part.has_length else None,
            detail=_DETAIL[self.detail.get()] if part.has_detail_choice else None,
            hand=_HAND[self.hand.get()],
            allowance=float(self.allowance.get()) if part.accepts_allowance else 0.0,
            diameter=float(self.diameter.get()) if custom else None,
            pitch=float(self.pitch.get()) if custom else None,
        )

    def _export(self) -> None:
        if self.busy:
            return
        try:
            request = self._request()
        except ValueError as exc:
            messagebox.showerror("检查参数", str(exc), parent=self.root)
            return

        selected = filedialog.asksaveasfilename(
            parent=self.root, title="保存 STEP",
            initialdir=self.last_export.parent if self.last_export else Path.cwd(),
            initialfile=f"{request.filename_stem}.step",
            defaultextension=".step", filetypes=[("STEP", "*.step *.stp")],
            confirmoverwrite=False,
        )
        if not selected:
            return
        target = Path(selected)
        overwrite = target.exists()
        if overwrite and not messagebox.askyesno("覆盖 STEP", f"覆盖 {target.name}？",
                                                  parent=self.root):
            return
        self.busy = True
        self.generate.state(["disabled"])
        self.status.set("正在生成并校验实体…")
        Thread(target=self._run_export, args=(request, target, overwrite)).start()
        self.root.after(100, self._wait_for_export)

    def _run_export(self, request: PartRequest, target: Path, overwrite: bool) -> None:
        try:
            from .geometry import write_step

            self.result.put(write_step(request, target, overwrite=overwrite))
        except Exception as exc:
            self.result.put(exc)

    def _wait_for_export(self) -> None:
        try:
            result = self.result.get_nowait()
        except Empty:
            self.root.after(100, self._wait_for_export)
            return

        self.busy = False
        self.generate.state(["!disabled"])
        if isinstance(result, Exception):
            self.status.set("生成失败，可调整参数或保存位置后重试。")
            messagebox.showerror("生成失败", str(result), parent=self.root)
        else:
            self.last_export = result
            self.copy_path.state(["!disabled"])
            self.status.set(f"已生成 {result.name}。可复制路径并在 Plasticity 中导入。")

    def _copy_path(self) -> None:
        if self.last_export is None:
            return
        self.root.clipboard_clear()
        self.root.clipboard_append(os.fspath(self.last_export))
        self.status.set("STEP 路径已复制。")

    def _close(self) -> None:
        if self.busy:
            self.status.set("正在生成 STEP，完成后可关闭窗口。")
        else:
            self.root.destroy()


def run() -> None:
    root = tk.Tk()
    FastenerWindow(root)
    root.mainloop()

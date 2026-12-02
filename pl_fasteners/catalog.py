"""Fastener options and dimension conventions shared by the interface and CLI."""

from dataclasses import dataclass
from math import isfinite, sqrt


@dataclass(frozen=True)
class ThreadSize:
    diameter: float
    pitch: float
    warehouse_key: str

    @property
    def minor_radius(self) -> float:
        # The 60° basic profile used by bd_warehouse.IsoThread.
        return self.diameter / 2 - 5 * sqrt(3) * self.pitch / 16


_METRIC_PITCH = {
    "M2": 0.4,
    "M2.5": 0.45,
    "M3": 0.5,
    "M4": 0.7,
    "M5": 0.8,
    "M6": 1.0,
    "M8": 1.25,
    "M10": 1.5,
    "M12": 1.75,
}
_UNC_DIAMETER_INCH = {
    "#4-40": 0.112,
    "#6-32": 0.138,
    "#8-32": 0.164,
    "#10-24": 0.190,
    "1/4-20": 1 / 4,
    "5/16-18": 5 / 16,
    "3/8-16": 3 / 8,
}
METRIC = tuple(_METRIC_PITCH)
UNC = tuple(_UNC_DIAMETER_INCH)
THREAD_SIZES = {
    **{
        size: ThreadSize(float(size[1:]), pitch, f"{size}-{pitch:g}")
        for size, pitch in _METRIC_PITCH.items()
    },
    **{
        size: ThreadSize(diameter * 25.4, 25.4 / int(size.split("-")[1]), size)
        for size, diameter in _UNC_DIAMETER_INCH.items()
    },
}


@dataclass(frozen=True)
class PartType:
    label: str
    family: str
    sizes: tuple[str, ...]

    @property
    def has_length(self) -> bool:
        return self.family not in {"nut", "washer"}

    @property
    def has_detail_choice(self) -> bool:
        return self.family in {"screw", "nut", "rod"}

    @property
    def accepts_allowance(self) -> bool:
        return self.family in {"thread-cutter", "clearance-cutter"}


PART_TYPES = {
    "socket-cap": PartType("内六角圆柱头（ISO 4762 / ASME B18.3）", "screw", METRIC + UNC),
    "hex-bolt": PartType("外六角全牙（ISO 4017）", "screw", METRIC),
    "hex-bolt-partial": PartType("外六角半牙（ISO 4014）", "screw", METRIC),
    "countersunk": PartType("内六角沉头（ISO 10642）", "screw", METRIC[2:]),
    "phillips-flat": PartType("十字沉头（ISO 7046）", "screw", METRIC[:-1]),
    "button-head": PartType("内六角半圆头（ISO 7380-1）", "screw", METRIC[2:]),
    "phillips-pan": PartType("十字盘头（ISO 7045）", "screw", METRIC[:-1]),
    "torx-pan": PartType("内梅花盘头（ISO 14583）", "screw", METRIC[:-1]),
    "slotted-pan": PartType("一字盘头（ISO 1580）", "screw", METRIC[:-1]),
    "set-screw": PartType("无头紧定螺钉（ISO 4026）", "screw", METRIC),
    "thread-rod": PartType("螺纹杆", "rod", METRIC + UNC + ("custom",)),
    "hex-nut": PartType("六角螺母（ISO 4032）", "nut", METRIC),
    "plain-washer": PartType("平垫圈（ISO 7089）", "washer", METRIC),
    "thread-cutter": PartType("内螺纹刀具", "thread-cutter", METRIC + UNC + ("custom",)),
    "clearance-cutter": PartType("光孔刀具", "clearance-cutter", METRIC + UNC),
}


@dataclass(frozen=True)
class PartRequest:
    kind: str
    size: str
    length: float | None = None
    detail: str | None = None
    hand: str = "right"
    allowance: float = 0.0
    diameter: float | None = None
    pitch: float | None = None

    def __post_init__(self) -> None:
        if self.kind not in PART_TYPES:
            raise ValueError(f"未知零件类型 {self.kind}。")
        part = self.part_type
        if self.size not in part.sizes:
            raise ValueError(f"该零件类型没有 {self.size} 规格。")
        if self.size == "custom":
            if not _positive(self.diameter) or not _positive(self.pitch):
                raise ValueError("自定义公称直径和螺距须为正数。")
            if self.thread.minor_radius <= 0:
                raise ValueError("公称直径过小，无法容纳该螺距的 60° 牙型。")
        elif self.diameter is not None or self.pitch is not None:
            raise ValueError("自定义直径和螺距仅适用于自定义规格。")

        if part.has_length and not _positive(self.length):
            raise ValueError("长度或刀具深度须为正数，单位为 mm。")
        if not part.has_length and self.length is not None:
            raise ValueError("该零件的厚度由规格确定。")
        valid_detail = {"helical", "smooth"} if part.has_detail_choice else {
            "helical" if part.family == "thread-cutter" else "smooth"
        }
        if self.detail is not None and self.detail not in valid_detail:
            raise ValueError(f"该零件支持的细节模式为 {'、'.join(sorted(valid_detail))}。")
        if self.hand not in {"right", "left"}:
            raise ValueError("旋向须为右旋或左旋。")
        if not isfinite(self.allowance) or self.allowance < 0:
            raise ValueError("单边径向补偿须为非负数。")
        if self.allowance and not part.accepts_allowance:
            raise ValueError("单边径向补偿仅适用于刀具。")

    @property
    def part_type(self) -> PartType:
        return PART_TYPES[self.kind]

    @property
    def thread(self) -> ThreadSize:
        if self.size == "custom":
            assert self.diameter is not None and self.pitch is not None
            return ThreadSize(self.diameter, self.pitch, "")
        return THREAD_SIZES[self.size]

    @property
    def has_helix(self) -> bool:
        if self.detail is not None:
            return self.detail == "helical"
        return self.part_type.family not in {"washer", "clearance-cutter"}

    @property
    def filename_stem(self) -> str:
        size = f"D{self.diameter:g}-P{self.pitch:g}" if self.size == "custom" else self.size
        size = size.replace("/", "_").replace("#", "No")
        items = [self.kind, size]
        if self.length is not None:
            items.append(f"L{self.length:g}")
        if self.has_helix:
            items.append("LH" if self.hand == "left" else "RH")
        if self.part_type.has_detail_choice:
            items.append("thread" if self.has_helix else "smooth")
        if self.allowance:
            items.append(f"rad{self.allowance:g}")
        return "_".join(items)


def _positive(value: float | None) -> bool:
    return value is not None and isfinite(value) and value > 0

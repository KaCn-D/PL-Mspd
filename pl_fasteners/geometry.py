"""Generate a single closed B-Rep solid and export it in millimetres."""

from io import BytesIO
import os
from pathlib import Path
from tempfile import NamedTemporaryFile

from bd_warehouse import fastener
from bd_warehouse.thread import IsoThread
from build123d import Plane, Pos, Shape, Solid, Unit, export_step

from .catalog import PartRequest


_SCREWS = {
    "socket-cap": (fastener.SocketHeadCapScrew, "iso4762"),
    "hex-bolt": (fastener.HexHeadScrew, "iso4017"),
    "hex-bolt-partial": (fastener.HexHeadScrew, "iso4014"),
    "countersunk": (fastener.CounterSunkScrew, "iso10642"),
    "phillips-flat": (fastener.CounterSunkScrew, "iso7046"),
    "button-head": (fastener.ButtonHeadScrew, "iso7380_1"),
    "phillips-pan": (fastener.RaisedCheeseHeadScrew, "iso7045"),
    "torx-pan": (fastener.PanHeadScrew, "iso14583"),
    "slotted-pan": (fastener.PanHeadScrew, "iso1580"),
    "set-screw": (fastener.SetScrew, "iso4026"),
}


class GeometryError(RuntimeError):
    """The CAD kernel could not produce a valid, connected solid."""


def _join_solids(shape: Shape) -> Shape:
    solids = shape.solids()
    if not solids:
        raise GeometryError("几何内核没有返回实体。")
    return solids[0].fuse(*solids[1:]) if len(solids) > 1 else solids[0]


def _screw(request: PartRequest) -> Shape:
    screw_type, standard = _SCREWS[request.kind]
    if request.kind == "socket-cap" and not request.size.startswith("M"):
        standard = "asme_b18.3"
    thread = request.thread
    screw = screw_type(
        size=thread.warehouse_key,
        length=request.length,
        fastener_type=standard,
        hand=request.hand,
        simple=not request.has_helix,
    )
    if request.has_helix:
        return _join_solids(screw)

    # The library's simple core ends at the minor diameter. Add only an annular
    # sleeve up to nominal diameter, preserving the drive recess of set screws.
    z_start = -screw.length_offset() - screw.grip_length - screw.thread_offset - screw.thread_length
    plane = Plane.XY.offset(z_start)
    outer = Solid.make_cylinder(thread.diameter / 2, screw.thread_length, plane)
    overlap = min(thread.minor_radius / 10, thread.pitch / 20)
    inside = Solid.make_cylinder(thread.minor_radius - overlap, screw.thread_length, plane)
    return _join_solids(screw).fuse(outer.cut(inside))


def _shaft(request: PartRequest) -> Shape:
    length = request.length
    thread = request.thread
    diameter = thread.diameter + 2 * request.allowance
    plane = Plane.XY.offset(-length)
    if not request.has_helix:
        return Solid.make_cylinder(diameter / 2, length, plane)

    profile = IsoThread(
        major_diameter=diameter,
        pitch=thread.pitch,
        length=length,
        external=True,
        hand=request.hand,
        end_finishes=("square", "square"),
        interference=min(thread.pitch / 10, thread.minor_radius / 4),
    ).move(Pos(Z=-length))
    core = Solid.make_cylinder(profile.min_radius, length, plane)
    return core.fuse(*profile.solids())


def build_solid(request: PartRequest) -> Solid:
    """Create a solid on the Z axis with the placement datum at Z=0."""
    family = request.part_type.family
    try:
        if family == "screw":
            shape = _screw(request)
        elif family == "nut":
            shape = _join_solids(fastener.HexNut(
                request.thread.warehouse_key, "iso4032",
                hand=request.hand, simple=not request.has_helix,
            ))
        elif family == "washer":
            shape = fastener.PlainWasher(request.size, "iso7089")
        else:
            shape = _shaft(request)

        solids = shape.solids()
        if len(solids) != 1 or not solids[0].is_valid or solids[0].volume <= 0:
            raise GeometryError("参数对应的结果未形成一个有效的封闭实体。")
    except GeometryError:
        raise
    except Exception as exc:
        raise GeometryError(f"无法生成 {request.filename_stem}。{exc}") from exc
    solid = solids[0]
    solid.label = request.filename_stem
    return solid


def write_step(request: PartRequest, target: Path, *, overwrite: bool = False) -> Path:
    """Export before committing the file so a failed build preserves existing output."""
    target = target.expanduser().absolute()
    if target.suffix.lower() not in {".step", ".stp"}:
        raise ValueError("文件扩展名应为 .step 或 .stp。")
    if target.exists() and not overwrite:
        raise FileExistsError(f"文件已存在。{target}")

    solid = build_solid(request)
    contents = BytesIO()
    export_step(solid, contents, unit=Unit.MM)
    target.parent.mkdir(parents=True, exist_ok=True)
    with NamedTemporaryFile(dir=target.parent, prefix=".pl-fasteners-", delete=False) as staging:
        staged_path = Path(staging.name)
        try:
            staging.write(contents.getbuffer())
            staging.close()
            if overwrite:
                staged_path.replace(target)
            elif os.name == "nt":
                staged_path.rename(target)  # Windows rename rejects an existing target.
            else:
                os.link(staged_path, target)  # Publish atomically without overwriting on POSIX.
        finally:
            staging.close()
            staged_path.unlink(missing_ok=True)
    return target

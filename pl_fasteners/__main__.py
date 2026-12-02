"""Desktop launcher and command-line entry point."""

import argparse
from pathlib import Path

from .catalog import PART_TYPES, PartRequest


def main() -> int:
    parser = argparse.ArgumentParser(description="生成用于 Plasticity 的 STEP 紧固件。")
    subparsers = parser.add_subparsers(dest="command")
    listing = subparsers.add_parser("list", help="列出零件型号与可用螺纹规格")
    listing.add_argument("--kind", choices=PART_TYPES)
    generate = subparsers.add_parser("generate", help="生成单个 STEP 实体")
    generate.add_argument("--kind", required=True, choices=PART_TYPES)
    generate.add_argument("--size", required=True, help="例如 M6、1/4-20 或 custom")
    generate.add_argument("--length", type=float, help="公称长度或刀具深度，mm")
    generate.add_argument("--detail", choices=("helical", "smooth"))
    generate.add_argument("--hand", choices=("right", "left"), default="right")
    generate.add_argument("--allowance", type=float, default=0.0, help="刀具单边径向补偿，mm")
    generate.add_argument("--diameter", type=float, help="自定义螺纹公称直径，mm")
    generate.add_argument("--pitch", type=float, help="自定义螺距，mm")
    generate.add_argument("--output", type=Path)
    generate.add_argument("--overwrite", action="store_true", help="允许覆盖同名文件")
    args = parser.parse_args()
    if args.command is None:
        from .gui import run

        run()
        return 0
    if args.command == "list":
        kinds = (args.kind,) if args.kind else PART_TYPES
        for kind in kinds:
            part = PART_TYPES[kind]
            print(f"{kind}  {part.label}\n  {', '.join(part.sizes)}")
        return 0

    from .geometry import write_step

    try:
        request = PartRequest(
            kind=args.kind, size=args.size, length=args.length, detail=args.detail,
            hand=args.hand, allowance=args.allowance, diameter=args.diameter, pitch=args.pitch,
        )
        output = args.output or Path("out") / f"{request.filename_stem}.step"
        print(write_step(request, output, overwrite=args.overwrite))
    except (ValueError, OSError, RuntimeError) as exc:
        parser.exit(1, f"{exc}\n")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

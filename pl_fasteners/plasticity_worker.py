"""Catalog and STEP generation for the in-window Plasticity command."""

import argparse
import json
from pathlib import Path
import sys

from .catalog import PART_TYPES, PartRequest


def _catalog() -> dict:
    return {
        kind: {
            "label": part.label,
            "sizes": part.sizes,
            "length": part.has_length,
            "detail": part.has_detail_choice,
            "hand": part.has_detail_choice or part.family == "thread-cutter",
            "allowance": part.accepts_allowance,
            "lengthLabel": (
                "总长（含头，mm）" if kind in {"countersunk", "phillips-flat"}
                else "刀具深度（mm）" if part.accepts_allowance else "长度（mm）"
            ),
        }
        for kind, part in PART_TYPES.items()
    }


def main() -> int:
    parser = argparse.ArgumentParser()
    commands = parser.add_subparsers(dest="command", required=True)
    commands.add_parser("catalog")
    generate = commands.add_parser("generate")
    generate.add_argument("directory", type=Path)
    args = parser.parse_args()

    if args.command == "catalog":
        print(json.dumps(_catalog(), ensure_ascii=False))
        return 0

    from .geometry import write_step

    try:
        request = PartRequest(**json.load(sys.stdin))
        output = write_step(request, args.directory / f"{request.filename_stem}.step")
    except (TypeError, ValueError, OSError, RuntimeError) as exc:
        print(str(exc), file=sys.stderr)
        return 1
    print(json.dumps({"filename": output.name}))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

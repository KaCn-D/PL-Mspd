"""Regression checks for length conventions, thread geometry and STEP exchange."""

from math import cos, pi, sin
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

from build123d import Align, Box, Pos, import_step

from pl_fasteners.catalog import PART_TYPES, PartRequest
from pl_fasteners.geometry import GeometryError, build_solid, write_step


class SpecificationTests(unittest.TestCase):
    def test_metric_and_unc_dimensions(self):
        metric = PartRequest("socket-cap", "M6", 20).thread
        inch = PartRequest("socket-cap", "1/4-20", 19.05).thread
        self.assertEqual((metric.diameter, metric.pitch), (6, 1))
        self.assertEqual((inch.diameter, inch.pitch), (6.35, 1.27))

    def test_rejects_unsupported_or_invalid_parameters(self):
        cases = (
            dict(kind="hex-nut", size="1/4-20"),
            dict(kind="hex-nut", size="M6", length=10),
            dict(kind="socket-cap", size="M6", length=float("inf")),
            dict(kind="socket-cap", size="M6", length=20, allowance=0.2),
            dict(kind="thread-cutter", size="M6", length=10, detail="smooth"),
            dict(kind="thread-rod", size="custom", length=10, diameter=1, pitch=2),
            dict(kind="clearance-cutter", size="M6", length=10, allowance=-0.2),
        )
        for case in cases:
            with self.subTest(case=case):
                with self.assertRaises(ValueError):
                    PartRequest(**case)


class GeometryTests(unittest.TestCase):
    def test_default_metric_presets_produce_closed_solids(self):
        for kind, part in PART_TYPES.items():
            with self.subTest(kind=kind):
                request = PartRequest(kind, "M6", 12 if part.has_length else None)
                solid = build_solid(request)
                self.assertEqual(len(solid.solids()), 1)
                self.assertTrue(solid.is_valid)
                self.assertGreater(solid.volume, 0)

    def test_screw_length_datums(self):
        cap = build_solid(PartRequest("socket-cap", "M6", 16, detail="smooth"))
        flat = build_solid(PartRequest("countersunk", "M6", 16, detail="smooth"))
        self.assertAlmostEqual(cap.bounding_box().min.Z, -16, places=5)
        self.assertAlmostEqual(cap.bounding_box().max.Z, 6, places=5)
        self.assertAlmostEqual(flat.bounding_box().min.Z, -16, places=5)
        self.assertAlmostEqual(flat.bounding_box().max.Z, 0, places=5)

    def test_simplified_set_screw_keeps_nominal_diameter_and_recess(self):
        solid = build_solid(PartRequest("set-screw", "M3", 6, detail="smooth"))
        self.assertAlmostEqual(solid.bounding_box().size.X, 3, places=5)
        self.assertFalse(solid.is_inside((0, 0, -0.2)))
        self.assertTrue(solid.is_inside((0, 0, -5)))

    def test_threaded_bolt_and_nut_have_more_faces_than_simplified_models(self):
        for kind, length in (("hex-bolt", 8), ("hex-nut", None)):
            with self.subTest(kind=kind):
                plain = build_solid(PartRequest(kind, "M6", length, "smooth"))
                detailed = build_solid(PartRequest(kind, "M6", length, "helical"))
                self.assertGreater(len(detailed.faces()), len(plain.faces()))

    def test_threaded_cutter_can_cut_a_single_valid_solid(self):
        cutter = build_solid(PartRequest("thread-cutter", "M6", 10, allowance=0.15))
        plate = Box(12, 12, 6, align=(Align.CENTER, Align.CENTER, Align.MIN))
        plate = plate.move(Pos(Z=-8))
        cut_plate = plate.cut(cutter)
        self.assertTrue(cut_plate.is_valid)
        self.assertEqual(len(cut_plate.solids()), 1)
        self.assertGreater(len(cut_plate.faces()), len(plate.faces()))
        self.assertLess(cut_plate.volume, plate.volume)
        self.assertAlmostEqual(cutter.bounding_box().size.X, 6.3, places=4)

    def test_custom_pitch_and_thread_hand_change_actual_geometry(self):
        def shaft(hand):
            return build_solid(PartRequest(
                "thread-rod", "custom", 8, hand=hand, diameter=6, pitch=1.2
            ))

        right, left = shaft("right"), shaft("left")
        radius = 2.88
        angle = pi / 3
        x, y = radius * cos(angle), radius * sin(angle)
        heights = [-5 + i * 0.075 for i in range(16)]
        radial_section = [right.is_inside((x, y, z)) for z in heights]
        self.assertIn(True, radial_section)
        self.assertIn(False, radial_section)
        self.assertEqual(radial_section, [right.is_inside((x, y, z + 1.2)) for z in heights])
        self.assertNotEqual(radial_section, [left.is_inside((x, y, z)) for z in heights])


class ExportTests(unittest.TestCase):
    def test_step_round_trip_keeps_one_solid_and_mm_dimensions(self):
        with TemporaryDirectory() as output:
            path = Path(output) / "测试" / "socket-cap.step"
            request = PartRequest("socket-cap", "1/4-20", 12.7)
            self.assertEqual(write_step(request, path), path)
            imported = import_step(path)
            self.assertEqual(len(imported.solids()), 1)
            self.assertTrue(imported.is_valid)
            self.assertAlmostEqual(imported.bounding_box().min.Z, -12.7, places=5)
            self.assertIn(request.filename_stem, path.read_text(encoding="ascii"))

    def test_failed_export_preserves_existing_file(self):
        with TemporaryDirectory() as output:
            path = Path(output) / "part.step"
            path.write_bytes(b"existing")
            washer = PartRequest("plain-washer", "M6")
            with self.assertRaises(FileExistsError):
                write_step(washer, path)
            too_short = PartRequest("countersunk", "M6", 1)
            with self.assertRaises(GeometryError):
                write_step(too_short, path, overwrite=True)
            self.assertEqual(path.read_bytes(), b"existing")
            self.assertEqual(list(Path(output).iterdir()), [path])
            write_step(washer, path, overwrite=True)
            self.assertEqual(len(import_step(path).solids()), 1)


if __name__ == "__main__":
    unittest.main()

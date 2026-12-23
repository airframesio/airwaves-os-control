import test from "node:test";
import assert from "node:assert/strict";
import { parsePpm, ppmSupport } from "./radioPpm.ts";

test("a typed frequency correction is a number of ppm within the limit", () => {
  assert.equal(parsePpm("1.5"), 1.5);
  assert.equal(parsePpm(" -0.34 ppm "), -0.34);
  assert.equal(parsePpm("+52"), 52);
  assert.equal(parsePpm(".5"), 0.5);
  // Blank and zero both mean no correction.
  for (const v of ["", "  ", "0", "0.0", "-0"]) assert.equal(parsePpm(v), undefined);
  for (const v of ["abc", "1,5", "1e2", "201", "-200.5", "-", "."]) assert.equal(parsePpm(v), null, v);
  assert.equal(parsePpm("60", 50), null);
  // A unit with no number is not a way to clear the correction.
  for (const v of ["ppm", " PPM "]) assert.equal(parsePpm(v), null, v);
  assert.equal(parsePpm("1.23449"), 1.234);
  assert.equal(parsePpm("0.0001"), undefined);
});

test("the Airspy HF+ has no correction and native radios need a recent xng", () => {
  assert.deepEqual(ppmSupport("airspy_hf"), { supported: false });
  assert.deepEqual(ppmSupport("rtl_sdr"), { supported: true });
  assert.deepEqual(ppmSupport("sdr_play"), { supported: true });
  assert.deepEqual(ppmSupport("airspy", { airspy: "0.45.0", hackrf: "0.43.0" }), { supported: true, minXng: "0.45.0" });
  assert.deepEqual(ppmSupport("hack_rf"), { supported: true, minXng: "0.43.0" });
});

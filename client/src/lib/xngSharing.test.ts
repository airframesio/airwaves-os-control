import test from "node:test";
import assert from "node:assert/strict";
import { optedIn, plannedModes } from "./xngSharing.ts";

test("AW-002 sharing needs an affirmative saved value", () => {
  for (const v of [undefined, "", "maybe", "off", "0", "false"]) assert.equal(optedIn(v), false);
  for (const v of ["1", "TRUE", " on ", "Yes"]) assert.equal(optedIn(v), true);
});

test("AW-002 include secondary and retained modes once, excluding disabled radios", () => {
  assert.deepEqual(plannedModes("radio=acars+vdl2@21.5, b=off, c=acars+airband\nd=sonde"), [
    "acars", "vdl2", "airband", "sonde",
  ]);
});

import assert from "node:assert/strict";
import { test } from "node:test";

import { shouldNudge } from "./save-nudge.ts";

const base = {
  available: true,
  loading: false,
  signedIn: false,
  shownBefore: false,
};

test("a student without an account is asked once, before the first save", () => {
  assert.equal(shouldNudge(base), true);
  assert.equal(shouldNudge({ ...base, shownBefore: true }), false);
});

test("no question for a signed-in student, or when accounts are not set up", () => {
  assert.equal(shouldNudge({ ...base, signedIn: true }), false);
  assert.equal(shouldNudge({ ...base, available: false }), false);
  assert.equal(shouldNudge({ ...base, loading: true }), false);
});

// © 2026 Farid Asnawi. All rights reserved. Proprietary. See LICENSE.
import { test } from "node:test";
import assert from "node:assert/strict";
import { isKnownPublicPlantParam, plantKey, plantPathPrefix, publicPlantCode, publicPlantParam } from "./plant";

test("keeps the original plant's public addresses and gives P2/P3 their own", () => {
  assert.equal(publicPlantCode("/find-locker"), "P1");
  assert.equal(publicPlantCode("/ticket"), "P1");
  assert.equal(publicPlantCode("/p2/find-locker"), "P2");
  assert.equal(publicPlantCode("/P3/locker-identity-update"), "P3");
  assert.equal(plantPathPrefix("P1"), "");
  assert.equal(plantPathPrefix("P2"), "/p2");
  assert.equal(plantPathPrefix("P3"), "/p3");
});

test("links between public pages stay inside the same plant", () => {
  assert.equal(publicPlantParam("/find-locker"), undefined);
  assert.equal(publicPlantParam("/p2/ticket"), "p2");
});

test("serves public pages only for P1, P2 and P3", () => {
  assert.equal(isKnownPublicPlantParam(undefined), true);
  assert.equal(isKnownPublicPlantParam("p2"), true);
  assert.equal(isKnownPublicPlantParam("P3"), true);
  assert.equal(isKnownPublicPlantParam("p1"), false);
  assert.equal(isKnownPublicPlantParam("p9"), false);
  assert.equal(isKnownPublicPlantParam("admin"), false);
});

test("leaves the original plant's saved-settings keys unchanged when no other plant is in use", () => {
  assert.equal(plantKey("lockerops.lockers.filters"), "lockerops.lockers.filters");
});

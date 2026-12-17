// © 2026 Farid Asnawi. All rights reserved. Proprietary. See LICENSE.
import { test } from "node:test";
import assert from "node:assert/strict";
import { isPublicPlantParamWellFormed, plantKey, plantPathPrefix, publicPlantCode, publicPlantParam } from "./plant";

test("keeps the original plant's public addresses and gives P2/P3 their own", () => {
  assert.equal(publicPlantCode("/find-locker"), "P1");
  assert.equal(publicPlantCode("/ticket"), "P1");
  assert.equal(publicPlantCode("/p2/find-locker"), "P2");
  assert.equal(publicPlantCode("/P3/locker-identity-update"), "P3");
  assert.equal(plantPathPrefix("P1"), "");
  assert.equal(plantPathPrefix("P2"), "/p2");
  assert.equal(plantPathPrefix("P3"), "/p3");
});

test("a plant code with a letter gets its own lowercase public addresses", () => {
  assert.equal(plantPathPrefix("P2A"), "/p2a");
  assert.equal(publicPlantCode("/p2a/find-locker"), "P2A");
  assert.equal(publicPlantCode("/p2a/locker-identity-update"), "P2A");
  assert.equal(publicPlantCode("/P2A/ticket"), "P2A");
  assert.equal(publicPlantParam("/p2a/ticket"), "p2a");
  assert.equal(publicPlantCode("/p2/find-locker"), "P2");
});

test("links between public pages stay inside the same plant", () => {
  assert.equal(publicPlantParam("/find-locker"), undefined);
  assert.equal(publicPlantParam("/p2/ticket"), "p2");
});

test("Identity Update resolves each QR URL independently of the selected plant", () => {
  assert.equal(publicPlantCode("/locker-identity-update"), "P1");
  assert.equal(publicPlantCode("/p2/locker-identity-update"), "P2");
  assert.equal(publicPlantCode("/p2a/locker-identity-update"), "P2A");
  assert.equal(publicPlantCode("/p3/locker-identity-update"), "P3");
});

test("only plant codes, never other words or the original plant's code, can start a public address", () => {
  assert.equal(isPublicPlantParamWellFormed(undefined), true);
  assert.equal(isPublicPlantParamWellFormed("p2"), true);
  assert.equal(isPublicPlantParamWellFormed("p2a"), true);
  assert.equal(isPublicPlantParamWellFormed("P3"), true);
  assert.equal(isPublicPlantParamWellFormed("p1"), false);
  assert.equal(isPublicPlantParamWellFormed("admin"), false);
  assert.equal(isPublicPlantParamWellFormed("p2-a"), false);
});

test("leaves the original plant's saved-settings keys unchanged when no other plant is in use", () => {
  assert.equal(plantKey("lockerops.lockers.filters"), "lockerops.lockers.filters");
});

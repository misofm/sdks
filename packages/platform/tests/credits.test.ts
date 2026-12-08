// Copyright (c) Miso Labs, Inc.
// SPDX-License-Identifier: Apache-2.0

import { test, expect } from "bun:test";
import { Transaction } from "@mysten/sui/transactions";
import {
  attachCompositionCredit,
  attachRecordingCredit,
  addReleaseCredit,
  type AttachCompositionCreditParams,
  type AttachRecordingCreditParams,
  type AddReleaseCreditParams,
  type CompositionRole,
  type RecordingRole,
} from "../src/credits.ts";

const PKG = "0x" + "cd".repeat(32);
const A = "0x" + "ab".repeat(32);
const SHARE = `${PKG}::share::Share`;

function compositionParams(over: Partial<Pick<AttachCompositionCreditParams, "displayName" | "roles">> = {}): AttachCompositionCreditParams {
  return {
    compositionId: A,
    compositionAdminCapId: A,
    partyId: A,
    displayName: "Writer",
    roles: [{ type: "Composer" }],
    compositionShareType: SHARE,
    compositionCreditsPackageId: PKG,
    misoCreditPackageId: PKG,
    ...over,
  };
}

function recordingParams(over: Partial<Pick<AttachRecordingCreditParams, "displayName" | "roles">> = {}): AttachRecordingCreditParams {
  return {
    recordingId: A,
    recordingAdminCapId: A,
    partyId: A,
    displayName: "Artist",
    roles: [{ type: "Producer" }],
    recordingShareType: SHARE,
    compositionShareType: SHARE,
    recordingCreditsPackageId: PKG,
    misoCreditPackageId: PKG,
    ...over,
  };
}

function releaseParams(over: Partial<Pick<AddReleaseCreditParams, "displayName">> = {}): AddReleaseCreditParams {
  return {
    releaseId: A,
    releaseAdminCapId: A,
    partyId: A,
    displayName: "Artist",
    role: "Primary",
    releaseCreditsPackageId: PKG,
    misoCreditPackageId: PKG,
    ...over,
  };
}

test("attachCompositionCredit rejects an empty display name", () => {
  expect(() => attachCompositionCredit(compositionParams({ displayName: "" }))).toThrow(/displayName must not be empty/);
});

test("attachRecordingCredit rejects an empty display name", () => {
  expect(() => attachRecordingCredit(recordingParams({ displayName: "" }))).toThrow(/displayName must not be empty/);
});

test("addReleaseCredit rejects an empty display name", () => {
  expect(() => addReleaseCredit(releaseParams({ displayName: "" }))).toThrow(/displayName must not be empty/);
});

test("display name limit counts UTF-8 BYTES, not code points", () => {
  const multibyte = "あ".repeat(67);
  expect(() => attachCompositionCredit(compositionParams({ displayName: multibyte }))).toThrow(/200 bytes.*got 201/);
  expect(() => attachRecordingCredit(recordingParams({ displayName: multibyte }))).toThrow(/200 bytes/);
  expect(() => addReleaseCredit(releaseParams({ displayName: multibyte }))).toThrow(/200 bytes/);
  expect(() => attachCompositionCredit(compositionParams({ displayName: "a".repeat(200) }))).not.toThrow();
});

test("attachCompositionCredit rejects an empty roles list", () => {
  expect(() => attachCompositionCredit(compositionParams({ roles: [] }))).toThrow(/at least one role/);
});

test("attachRecordingCredit rejects an empty roles list", () => {
  expect(() => attachRecordingCredit(recordingParams({ roles: [] }))).toThrow(/at least one role/);
});

test("attachCompositionCredit rejects more than 5 roles", () => {
  const roles: CompositionRole[] = [
    { type: "Adapter" },
    { type: "Arranger" },
    { type: "Composer" },
    { type: "Lyricist" },
    { type: "Songwriter" },
    { type: "Translator" },
  ];
  expect(() => attachCompositionCredit(compositionParams({ roles }))).toThrow(/at most 5 roles.*got 6/);
  expect(() => attachCompositionCredit(compositionParams({ roles: roles.slice(0, 5) }))).not.toThrow();
});

test("attachRecordingCredit rejects more than 10 roles", () => {
  const roles: RecordingRole[] = [
    { type: "Producer" },
    { type: "Vocalist" },
    { type: "Engineer" },
    { type: "Editor" },
    { type: "Conductor" },
    { type: "Narrator" },
    { type: "Orchestra" },
    { type: "Performer" },
    { type: "Programmer" },
    { type: "Soloist" },
    { type: "Speaker" },
  ];
  expect(() => attachRecordingCredit(recordingParams({ roles }))).toThrow(/at most 10 roles.*got 11/);
  expect(() => attachRecordingCredit(recordingParams({ roles: roles.slice(0, 10) }))).not.toThrow();
});

test("attachCompositionCredit rejects duplicate canonical roles", () => {
  expect(() =>
    attachCompositionCredit(compositionParams({ roles: [{ type: "Composer" }, { type: "Composer" }] })),
  ).toThrow(/duplicate role/);
});

test("attachCompositionCredit rejects duplicate Custom roles by name, allows distinct names", () => {
  expect(() =>
    attachCompositionCredit(
      compositionParams({ roles: [{ type: "Custom", name: "Beat Maker" }, { type: "Custom", name: "Beat Maker" }] }),
    ),
  ).toThrow(/duplicate role/);
  expect(() =>
    attachCompositionCredit(
      compositionParams({ roles: [{ type: "Custom", name: "Beat Maker" }, { type: "Custom", name: "Topliner" }] }),
    ),
  ).not.toThrow();
});

test("attachRecordingCredit rejects duplicate leveled roles, allows same type at different levels", () => {
  expect(() =>
    attachRecordingCredit(
      recordingParams({ roles: [{ type: "Producer", level: "Lead" }, { type: "Producer", level: "Lead" }] }),
    ),
  ).toThrow(/duplicate role/);
  expect(() =>
    attachRecordingCredit(recordingParams({ roles: [{ type: "Producer", level: "Lead" }, { type: "Producer" }] })),
  ).not.toThrow();
});

test("attachRecordingCredit dedupes Instrumentalist by instrument + level", () => {
  expect(() =>
    attachRecordingCredit(
      recordingParams({
        roles: [
          { type: "Instrumentalist", instrument: "Guitar" },
          { type: "Instrumentalist", instrument: "Guitar" },
        ],
      }),
    ),
  ).toThrow(/duplicate role/);
  expect(() =>
    attachRecordingCredit(
      recordingParams({
        roles: [
          { type: "Instrumentalist", instrument: "Guitar" },
          { type: "Instrumentalist", instrument: "Bass" },
        ],
      }),
    ),
  ).not.toThrow();
});

test("valid credit writers build offline without throwing", () => {
  const tx = new Transaction();
  attachCompositionCredit(compositionParams())(tx);
  attachRecordingCredit(
    recordingParams({ roles: [{ type: "Vocalist", level: "Lead" }, { type: "Instrumentalist", instrument: "Guitar" }] }),
  )(tx);
  addReleaseCredit(releaseParams())(tx);
  const kinds = (tx.getData() as { commands: { $kind: string }[] }).commands.map((c) => c.$kind);
  expect(kinds).toContain("MoveCall");
});

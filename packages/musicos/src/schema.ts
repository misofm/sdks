// Copyright (c) Miso Labs, Inc.
// SPDX-License-Identifier: Apache-2.0

import { Schema, SchemaTransformation } from "effect";
import { SuiSchema } from "@unconfirmed/sui-effect";
import * as composition from "./contracts/musicos/composition.ts";
import * as recording from "./contracts/musicos/recording.ts";
import * as release from "./contracts/musicos/release.ts";
import { mapComposition, mapRecording, mapRelease } from "./internal.ts";
import {
  Composition,
  Recording,
  Release,
  ReleaseAdminCap,
  ReleaseRegistry,
} from "./types.ts";

type WorkStateParts = { readonly type: "Initialized" } | { readonly type: "Published"; readonly timestampMs: number };

const ZERO_ADDRESS = `0x${"0".repeat(64)}`;

function encodePublishedState(state: Extract<WorkStateParts, { readonly type: "Published" }>) {
  return { $kind: "Published" as const, Published: String(state.timestampMs) };
}

function encodeCompositionState(state: WorkStateParts) {
  return state.type === "Published"
    ? encodePublishedState(state)
    : {
        $kind: "Initialized" as const,
        Initialized: {
          share_currency_id: ZERO_ADDRESS,
          consumed_treasury_cap_id: ZERO_ADDRESS,
          created_by: ZERO_ADDRESS,
          share_supply_before: "0",
          share_supply_after: "0",
          shares_returned: "0",
          share_decimals: 0,
          share_supply_fixed_after: false,
          created_admin_cap_id: ZERO_ADDRESS,
        },
      };
}

function encodeRecordingState(state: WorkStateParts) {
  return state.type === "Published"
    ? encodePublishedState(state)
    : {
        $kind: "Initialized" as const,
        Initialized: {
          share_currency_id: ZERO_ADDRESS,
          consumed_treasury_cap_id: ZERO_ADDRESS,
          created_by: ZERO_ADDRESS,
          composition_royalty_rate_bps: 0,
          share_supply_before: "0",
          shares_before_grant: "0",
          composition_shares_granted: "0",
          shares_returned: "0",
          share_decimals: 0,
          share_supply_fixed_after: false,
          composition_funds_sent: false,
          created_admin_cap_id: ZERO_ADDRESS,
        },
      };
}

function encodeReleaseState(state: WorkStateParts) {
  return state.type === "Published"
    ? encodePublishedState(state)
    : {
        $kind: "Initialized" as const,
        Initialized: {
          registry_id: ZERO_ADDRESS,
          release_digest: [],
          nonce: "0",
        },
      };
}

function encodeBps(bps: { readonly value: number }): [number] {
  return [bps.value];
}

function encodeTrack(track: {
  readonly state: "Unassigned" | "Assigned";
  readonly compositionId: string;
  readonly recordingId: string;
  readonly splitBps: { readonly value: number };
}) {
  return {
    state:
      track.state === "Assigned"
        ? { $kind: "Assigned" as const, Assigned: true }
        : { $kind: "Unassigned" as const, Unassigned: ZERO_ADDRESS },
    composition_id: track.compositionId,
    recording_id: track.recordingId,
    split_bps: encodeBps(track.splitBps),
  };
}

export const compositionContent = (packageId: string) =>
  SuiSchema.bcs(composition.Composition, `${packageId}::composition::Composition`).pipe(
    Schema.decodeTo(
      Composition,
      SchemaTransformation.transform<ReturnType<typeof mapComposition>, typeof composition.Composition.$inferType>({
        decode: (fields) => mapComposition(fields.id, fields),
        encode: (parts) => ({
          id: parts.id,
          state: encodeCompositionState(parts.state),
          title: parts.title,
          royalty_rate: encodeBps(parts.royaltyRate),
        }),
      }),
    ),
  );

export const compositionAdminCapContent = (packageId: string) =>
  SuiSchema.bcs(composition.CompositionAdminCap, `${packageId}::composition::CompositionAdminCap`);

export const recordingContent = (packageId: string) =>
  SuiSchema.bcs(recording.Recording, `${packageId}::recording::Recording`).pipe(
    Schema.decodeTo(
      Recording,
      SchemaTransformation.transform<ReturnType<typeof mapRecording>, typeof recording.Recording.$inferType>({
        decode: (fields) => mapRecording(fields.id, fields),
        encode: (parts) => ({
          id: parts.id,
          state: encodeRecordingState(parts.state),
          composition_id: parts.compositionId,
        }),
      }),
    ),
  );

export const recordingAdminCapContent = (packageId: string) =>
  SuiSchema.bcs(recording.RecordingAdminCap, `${packageId}::recording::RecordingAdminCap`);

export const releaseContent = (packageId: string) =>
  SuiSchema.bcs(release.Release, `${packageId}::release::Release`).pipe(
    Schema.decodeTo(
      Release,
      SchemaTransformation.transform<ReturnType<typeof mapRelease>, typeof release.Release.$inferType>({
        decode: (fields) => mapRelease(fields.id, fields),
        encode: (parts) => ({
          id: parts.id,
          state: encodeReleaseState(parts.state),
          title: parts.title,
          tracks: parts.tracks.map(encodeTrack),
        }),
      }),
    ),
  );

export const releaseRegistryContent = (packageId: string) =>
  SuiSchema.bcs(release.ReleaseRegistry, `${packageId}::release::ReleaseRegistry`).pipe(Schema.decodeTo(ReleaseRegistry));

export const releaseAdminCapContent = (packageId: string) =>
  SuiSchema.bcs(release.ReleaseAdminCap, `${packageId}::release::ReleaseAdminCap`).pipe(
    Schema.decodeTo(
      ReleaseAdminCap,
      SchemaTransformation.transform<{ readonly id: string; readonly releaseId: string }, typeof release.ReleaseAdminCap.$inferType>({
        decode: (fields) => ({ id: fields.id, releaseId: fields.release_id }),
        encode: (parts) => ({ id: parts.id, release_id: parts.releaseId }),
      }),
    ),
  );

export const compositionPublishedEventContent = SuiSchema.bcs(composition.CompositionPublishedEvent);
export const recordingPublishedEventContent = SuiSchema.bcs(recording.RecordingPublishedEvent);
export const releasePublishedEventContent = SuiSchema.bcs(release.ReleasePublishedEvent);
export const releaseRegistryCreatedEventContent = SuiSchema.bcs(release.ReleaseRegistryCreatedEvent);

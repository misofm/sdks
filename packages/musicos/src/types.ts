// Copyright (c) Miso Labs, Inc.
// SPDX-License-Identifier: Apache-2.0

import { Schema } from "effect";

export class BPS extends Schema.Class<BPS>("@misofm/musicos/BPS")({
  value: Schema.Number,
}) {}

const WorkState = Schema.Union([
  Schema.Struct({ type: Schema.Literal("Initialized") }),
  Schema.Struct({ type: Schema.Literal("Published"), timestampMs: Schema.Number }),
]);

export const CompositionState = WorkState;
export type CompositionState = typeof WorkState.Type;

export class Composition extends Schema.Class<Composition>("@misofm/musicos/Composition")({
  id: Schema.String,
  state: CompositionState,
  title: Schema.String,
  royaltyRate: BPS,
}) {}

export interface CompositionPublishedEvent {
  compositionId: string;
  compositionAdminCapId: string;
  clockId: string;
  titleBytes: number[];
  royaltyRateBps: number;
  publishedAtMs: string;
  sharedAfter: boolean;
  shareCurrencyId: string;
  consumedTreasuryCapId: string;
  createdBy: string;
  shareSupplyBefore: string;
  shareSupplyAfter: string;
  sharesReturned: string;
  shareDecimals: number;
  shareSupplyFixedAfter: boolean;
  createdAdminCapId: string;
}

export class CompositionAdminCap extends Schema.Class<CompositionAdminCap>("@misofm/musicos/CompositionAdminCap")({
  id: Schema.String,
  shareType: Schema.String,
}) {}

export const RecordingState = WorkState;
export type RecordingState = typeof WorkState.Type;

export class Recording extends Schema.Class<Recording>("@misofm/musicos/Recording")({
  id: Schema.String,
  state: RecordingState,
  compositionId: Schema.String,
}) {}

export interface RecordingPublishedEvent {
  recordingId: string;
  compositionId: string;
  recordingAdminCapId: string;
  clockId: string;
  publishedAtMs: string;
  sharedAfter: boolean;
  shareCurrencyId: string;
  consumedTreasuryCapId: string;
  createdBy: string;
  compositionRoyaltyRateBps: number;
  shareSupplyBefore: string;
  sharesBeforeGrant: string;
  compositionSharesGranted: string;
  sharesReturned: string;
  shareDecimals: number;
  shareSupplyFixedAfter: boolean;
  compositionFundsSent: boolean;
  createdAdminCapId: string;
}

export class RecordingAdminCap extends Schema.Class<RecordingAdminCap>("@misofm/musicos/RecordingAdminCap")({
  id: Schema.String,
  shareType: Schema.String,
}) {}

export const TrackState = Schema.Literals(["Unassigned", "Assigned"]);
export type TrackState = typeof TrackState.Type;

export class Track extends Schema.Class<Track>("@misofm/musicos/Track")({
  state: TrackState,
  compositionId: Schema.String,
  recordingId: Schema.String,
  splitBps: BPS,
}) {}

export const ReleaseState = WorkState;
export type ReleaseState = typeof WorkState.Type;

export class Release extends Schema.Class<Release>("@misofm/musicos/Release")({
  id: Schema.String,
  state: ReleaseState,
  title: Schema.String,
  tracks: Schema.Array(Track),
}) {}

export interface ReleasePublishedEvent {
  releaseId: string;
  releaseAdminCapId: string;
  clockId: string;
  titleBytes: number[];
  publishedAtMs: string;
  assignedTrackCount: string;
  sharedAfter: boolean;
  registryId: string;
  releaseDigest: number[];
  nonce: string;
  trackAllocations: { compositionId: string; recordingId: string; splitBps: number }[];
}

export interface ReleaseRegistryCreatedEvent {
  registryId: string;
  createdBy: string;
  sharedAfter: boolean;
}

export class ReleaseRegistry extends Schema.Class<ReleaseRegistry>("@misofm/musicos/ReleaseRegistry")({
  id: Schema.String,
}) {}

export class ReleaseAdminCap extends Schema.Class<ReleaseAdminCap>("@misofm/musicos/ReleaseAdminCap")({
  id: Schema.String,
  releaseId: Schema.String,
}) {}

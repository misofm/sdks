// Copyright (c) Miso Labs, Inc.
// SPDX-License-Identifier: Apache-2.0

/* eslint-disable @typescript-eslint/no-explicit-any */
type Parsed = any;

export function mapBps(d: Parsed): { value: number } {
  return { value: Number(Array.isArray(d) ? d[0] : d) };
}

export function mapState(
  d: Parsed,
): { type: "Initialized" } | { type: "Published"; timestampMs: number } {
  if (d?.$kind === "Published") return { type: "Published", timestampMs: Number(d.Published) };
  return { type: "Initialized" };
}

export function mapComposition(id: string, d: Parsed) {
  return {
    id,
    state: mapState(d.state),
    title: d.title as string,
    royaltyRate: mapBps(d.royalty_rate),
  };
}

export function mapRecording(id: string, d: Parsed) {
  return {
    id,
    state: mapState(d.state),
    compositionId: d.composition_id as string,
  };
}

export function mapTrack(d: Parsed) {
  return {
    state: (d.state?.$kind ?? "Unassigned") as "Unassigned" | "Assigned",
    compositionId: d.composition_id as string,
    recordingId: d.recording_id as string,
    splitBps: mapBps(d.split_bps),
  };
}

export function mapRelease(id: string, d: Parsed) {
  return {
    id,
    state: mapState(d.state),
    title: d.title as string,
    tracks: (d.tracks ?? []).map(mapTrack),
  };
}

// Copyright (c) Miso Labs, Inc.
// SPDX-License-Identifier: Apache-2.0

export const HLS_CONTRACT = "miso-hls/v1" as const;

export const RENDITIONS = [
  { id: "aac-96", nominalBitrate: 96_000 },
  { id: "aac-160", nominalBitrate: 160_000 },
  { id: "aac-256", nominalBitrate: 256_000 },
] as const;

export type Rendition = (typeof RENDITIONS)[number];
export type RenditionId = Rendition["id"];
export type NominalBitrate = Rendition["nominalBitrate"];

export const START_RENDITION: RenditionId = "aac-256" as const;

export const CODEC = "mp4a.40.2" as const;

export const CHANNELS = 2 as const;

export const SAMPLE_RATES = [44_100, 48_000] as const;
export type SampleRateHz = (typeof SAMPLE_RATES)[number];

export const DEFAULT_SEGMENT_TARGET_MS = 6_000;
export const MAX_SEGMENT_TARGET_MS = 10_000;

export const AAC_FRAME_SAMPLES = 1_024;

export const MAX_SEGMENTS_PER_RENDITION = 219;

export const MAX_QUILT_ITEMS = 666;

export const IDENTIFIER_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;

export const MASTER_PLAYLIST = "master.m3u8" as const;
export const PACKAGE_INDEX = "index.json" as const;
export const PACKAGE_INDEX_SCHEMA = "miso.transcode-package/1" as const;

export const PLAYLIST_CONTENT_TYPE = "application/vnd.apple.mpegurl" as const;
export const MEDIA_CONTENT_TYPE = "audio/mp4" as const;
export const PACKAGE_INDEX_CONTENT_TYPE = "application/json; charset=utf-8" as const;

const SEGMENT_SEQUENCE_DIGITS = 5;

export function renditionPlaylistIdentifier(id: RenditionId): string {
  return `${id}.m3u8`;
}

export function renditionInitIdentifier(id: RenditionId): string {
  return `${id}-init.mp4`;
}

export function segmentIdentifier(id: RenditionId, sequence: number): string {
  if (!Number.isSafeInteger(sequence) || sequence < 0) {
    throw new RangeError(`segment sequence must be a non-negative integer, got ${sequence}`);
  }
  return `${id}-${String(sequence).padStart(SEGMENT_SEQUENCE_DIGITS, "0")}.m4s`;
}

export function startLevelIndex(): number {
  return RENDITIONS.findIndex((rendition) => rendition.id === START_RENDITION);
}

export function warmIdentifiers(segments: number, rendition: RenditionId = START_RENDITION): string[] {
  if (!Number.isSafeInteger(segments) || segments < 0 || segments > MAX_SEGMENTS_PER_RENDITION) {
    throw new RangeError(`warm segments must be a non-negative integer at most ${MAX_SEGMENTS_PER_RENDITION}, got ${segments}`);
  }
  const identifiers = [MASTER_PLAYLIST, renditionPlaylistIdentifier(rendition), renditionInitIdentifier(rendition)];
  for (let sequence = 0; sequence < segments; sequence += 1) {
    identifiers.push(segmentIdentifier(rendition, sequence));
  }
  return identifiers;
}

export function contentTypeFor(identifier: string): string {
  if (identifier === PACKAGE_INDEX) return PACKAGE_INDEX_CONTENT_TYPE;
  if (identifier.endsWith(".m3u8")) return PLAYLIST_CONTENT_TYPE;
  return MEDIA_CONTENT_TYPE;
}

export function isValidIdentifier(identifier: string): boolean {
  return IDENTIFIER_PATTERN.test(identifier) && !identifier.includes("..");
}

export function canonicalItemOrder(segmentCounts: readonly number[]): string[] {
  if (segmentCounts.length !== RENDITIONS.length) {
    throw new RangeError(`expected ${RENDITIONS.length} segment counts, got ${segmentCounts.length}`);
  }
  const items: string[] = [PACKAGE_INDEX, MASTER_PLAYLIST];
  RENDITIONS.forEach((rendition, index) => {
    const count = segmentCounts[index]!;
    if (!Number.isSafeInteger(count) || count < 1 || count > MAX_SEGMENTS_PER_RENDITION) {
      throw new RangeError(`rendition ${rendition.id} has ${count} segments; must be 1..${MAX_SEGMENTS_PER_RENDITION}`);
    }
    items.push(renditionPlaylistIdentifier(rendition.id), renditionInitIdentifier(rendition.id));
    for (let sequence = 0; sequence < count; sequence += 1) {
      items.push(segmentIdentifier(rendition.id, sequence));
    }
  });
  return items;
}

export function conservativeSegmentCount(durationMs: number, targetMs: number): number {
  return Math.ceil((durationMs + Math.ceil((AAC_FRAME_SAMPLES * 1_000) / 44_100)) / targetMs);
}

export function chooseSegmentTargetMs(
  durationMs: number,
  maxSegmentsPerRendition: number = MAX_SEGMENTS_PER_RENDITION,
): number | undefined {
  if (
    !Number.isSafeInteger(durationMs) ||
    durationMs <= 0 ||
    !Number.isSafeInteger(maxSegmentsPerRendition) ||
    maxSegmentsPerRendition < 1
  ) {
    return undefined;
  }
  for (let target = DEFAULT_SEGMENT_TARGET_MS; target <= MAX_SEGMENT_TARGET_MS; target += 1) {
    if (conservativeSegmentCount(durationMs, target) <= maxSegmentsPerRendition) return target;
  }
  return undefined;
}

export function quiltItemUrl(base: string, quiltId: string, identifier: string): string {
  if (!isValidIdentifier(identifier)) throw new RangeError(`invalid item identifier: ${identifier}`);
  return `${base.replace(/\/$/, "")}/v1/blobs/by-quilt-id/${encodeURIComponent(quiltId)}/${identifier}`;
}

export function maxTrackDurationMs(): number {
  let low = 1;
  let high = 24 * 60 * 60 * 1_000;
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    if (chooseSegmentTargetMs(mid) === undefined) high = mid - 1;
    else low = mid;
  }
  return low;
}

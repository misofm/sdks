// Copyright (c) Miso Labs, Inc.
// SPDX-License-Identifier: Apache-2.0

import { Effect } from "effect";
import {
  MAX_SEGMENTS_PER_RENDITION,
  START_RENDITION,
  quiltItemUrl,
  warmIdentifiers,
  type RenditionId,
} from "./index.ts";
import { WarmError } from "./errors.ts";

const DEFAULT_WARM_SEGMENTS = 2;

export interface WarmOptions {
  segments?: number;
  rendition?: RenditionId;
  fetch?: typeof fetch;
}

function warmItem(doFetch: typeof fetch, url: string): Effect.Effect<void, WarmError> {
  return Effect.tryPromise({
    try: (signal) =>
      doFetch(url, { mode: "cors", credentials: "omit", signal }).then((response) => response.arrayBuffer()),
    catch: (cause) => new WarmError({ url, cause }),
  }).pipe(Effect.asVoid);
}

export function warmTrack(baseUrl: string, quiltId: string, options: WarmOptions = {}): Effect.Effect<void> {
  return Effect.suspend(() => {
    const segments = options.segments ?? DEFAULT_WARM_SEGMENTS;
    const rendition = options.rendition ?? START_RENDITION;
    const doFetch = options.fetch ?? fetch;
    const identifiers = warmIdentifiers(segments, rendition);

    return Effect.forEach(
      identifiers,
      (identifier) => warmItem(doFetch, quiltItemUrl(baseUrl, quiltId, identifier)).pipe(Effect.catch(() => Effect.void)),
      { concurrency: "unbounded", discard: true },
    );
  });
}

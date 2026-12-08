// Copyright (c) Miso Labs, Inc.
// SPDX-License-Identifier: Apache-2.0

import type { Schema } from "effect";
import { Effect } from "effect";
import { DecodeError, type Event } from "@unconfirmed/sui-effect";
import { SuiSchema } from "@unconfirmed/sui-effect";
import * as schema from "./schema.ts";
import { matchesEventSuffix, type EventDecoder } from "./parsers.ts";

function decoder<T>(codec: Schema.Codec<T, Uint8Array>, suffix: string): EventDecoder<T> {
  return ((input: Uint8Array | Event) => {
    if (input instanceof Uint8Array) {
      return SuiSchema.decode(codec, input);
    }
    if (!matchesEventSuffix(input.eventType, suffix)) {
      return Effect.fail(
        new DecodeError({ expectedType: suffix, issue: `event type ${input.eventType} does not name ${suffix}` }),
      );
    }
    return SuiSchema.decode(codec, input.bcs, { actualType: input.eventType });
  }) as EventDecoder<T>;
}

export const eventParsers = {
  core: {
    compositionPublished: decoder(schema.compositionPublishedEventContent, "composition::CompositionPublishedEvent"),
    recordingPublished: decoder(schema.recordingPublishedEventContent, "recording::RecordingPublishedEvent"),
    releasePublished: decoder(schema.releasePublishedEventContent, "release::ReleasePublishedEvent"),
    releaseRegistryCreated: decoder(schema.releaseRegistryCreatedEventContent, "release::ReleaseRegistryCreatedEvent"),
  },
} as const;

/** @deprecated A `{ parse }` codec, e.g. a generated `MoveStruct` or `MoveEnum`. Kept for platform's own event codecs; not used by musicos itself. */
export interface BcsParser<T> {
  parse(bytes: Uint8Array): T;
}

/** @deprecated Use `SuiSchema.decode` from `sui-effect`. Kept for platform's own event codecs; not used by musicos itself. */
export function decodeEvent<T>(codec: BcsParser<T>, bytes: Uint8Array): T {
  return codec.parse(bytes);
}

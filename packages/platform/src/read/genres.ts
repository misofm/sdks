// Copyright (c) Miso Labs, Inc.
// SPDX-License-Identifier: Apache-2.0

import { Effect, Result } from "effect";
import { ObjectId, Sui, SuiSchema } from "@unconfirmed/sui-effect";
import { Genre as GenreBcs } from "../contracts/genre/genre.ts";

function humanize(name: string): string {
  return name
    .split("_")
    .filter(Boolean)
    .map((w) => w.charAt(0) + w.slice(1).toLowerCase())
    .join(" ");
}

export const resolveGenreNames = Effect.fn("resolveGenreNames")(function* (
  ids: ReadonlyArray<string>,
): Effect.fn.Return<string[], never, Sui> {
  if (ids.length === 0) return [];
  const sui = yield* Sui;
  const results = yield* sui.getObjects(ids.map((id) => ObjectId.make(id)), { schema: SuiSchema.bcs(GenreBcs) }).pipe(
    Effect.catch(() => Effect.succeed([])),
  );
  const out: string[] = [];
  for (const result of results) {
    if (!Result.isSuccess(result)) continue;
    const name = result.success.content.name;
    if (name) out.push(humanize(name));
  }
  return out;
});

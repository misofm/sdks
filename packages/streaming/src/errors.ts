// Copyright (c) Miso Labs, Inc.
// SPDX-License-Identifier: Apache-2.0

import { Schema } from "effect";

export class WarmError extends Schema.TaggedError<WarmError>()("WarmError", {
  url: Schema.String,
  cause: Schema.Defect(),
}) {}

export class PlayerError extends Schema.TaggedError<PlayerError>()("PlayerError", {
  reason: Schema.Literals(["engine-load", "media", "fatal"]),
  message: Schema.String,
  cause: Schema.optional(Schema.Defect()),
}) {}

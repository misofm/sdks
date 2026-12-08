// Copyright (c) Miso Labs, Inc.
// SPDX-License-Identifier: Apache-2.0

import { Schema } from "effect";
import { ObjectId } from "@unconfirmed/sui-effect";

export const PartyKind = Schema.Literals(["individual", "group"]);
export type PartyKind = typeof PartyKind.Type;

export class Party extends Schema.Class<Party>("@misofm/partyos/Party")({
  id: ObjectId,
  kind: PartyKind,
  name: Schema.String,
  members: Schema.optionalKey(Schema.Array(ObjectId)),
  createdAtMs: Schema.Number,
}) {}

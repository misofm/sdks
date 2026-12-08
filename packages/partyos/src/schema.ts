// Copyright (c) Miso Labs, Inc.
// SPDX-License-Identifier: Apache-2.0

import { Schema, SchemaTransformation } from "effect";
import { SuiSchema } from "@unconfirmed/sui-effect";
import * as party from "./contracts/partyos/party.ts";
import { partyType } from "./queries.ts";
import { Party } from "./types.ts";

type PartyFields = typeof party.Party.$inferType;

function mapParty(fields: PartyFields): typeof Party.Encoded {
  const kind = fields.kind;
  if (kind.$kind === "Group") {
    return {
      id: fields.id,
      kind: "group",
      name: fields.name,
      members: kind.Group.contents,
      createdAtMs: Number(fields.created_at_ms),
    };
  }
  return {
    id: fields.id,
    kind: "individual",
    name: fields.name,
    createdAtMs: Number(fields.created_at_ms),
  };
}

function unmapParty(fields: typeof Party.Encoded): PartyFields {
  return {
    id: fields.id,
    kind:
      fields.kind === "group"
        ? { $kind: "Group", Group: { contents: [...(fields.members ?? [])] } }
        : { $kind: "Individual", Individual: true },
    name: fields.name,
    created_at_ms: String(fields.createdAtMs),
  };
}

export function partyContent(typeOrigin: string): Schema.Codec<Party, Uint8Array> {
  return SuiSchema.bcs(party.Party, partyType(typeOrigin)).pipe(
    Schema.decodeTo(Party, SchemaTransformation.transform({ decode: mapParty, encode: unmapParty })),
  );
}

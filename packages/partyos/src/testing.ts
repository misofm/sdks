import type { SuiClientTypes } from "@mysten/sui/client";
import { deriveDynamicFieldID } from "@mysten/sui/utils";
import type { FakeObject } from "@unconfirmed/sui-effect/testing";
import * as party from "./contracts/partyos/party.ts";
import { PARTYOS_TEST_DEPLOYMENT } from "./Partyos.ts";
import type { PartyKind } from "./types.ts";

export { PARTYOS_TEST_DEPLOYMENT };

export function fakeParty(input: {
  readonly id: string;
  readonly kind: PartyKind;
  readonly name: string;
  readonly members?: ReadonlyArray<string>;
  readonly createdAtMs?: number;
  readonly version?: bigint;
  readonly owner?: SuiClientTypes.ObjectOwner;
}): FakeObject {
  const createdAtMs = input.createdAtMs ?? 0;
  const kind =
    input.kind === "group"
      ? ({ Group: { contents: [...(input.members ?? [])] } } as const)
      : ({ Individual: true as const });
  return {
    objectId: input.id,
    type: `${PARTYOS_TEST_DEPLOYMENT.partyos}::party::Party`,
    version: input.version ?? 1n,
    owner: input.owner,
    content: party.Party.serialize({
      id: input.id,
      kind,
      name: input.name,
      created_at_ms: String(createdAtMs),
    }).toBytes(),
  };
}

export function fakeMembershipField(parent: string, keyTag: string, id: string): SuiClientTypes.DynamicFieldEntry {
  const bytes = party.MembershipKey.serialize([id]).toBytes();
  return {
    $kind: "DynamicField",
    fieldId: deriveDynamicFieldID(parent, keyTag, bytes),
    type: `0x2::dynamic_field::Field<${keyTag}, bool>`,
    name: { type: keyTag, bcs: bytes },
    valueType: "bool",
  };
}

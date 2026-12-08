// Copyright (c) Miso Labs, Inc.
// SPDX-License-Identifier: Apache-2.0

import { bcs } from "@mysten/sui/bcs";
import { deriveObjectID, normalizeStructTag } from "@mysten/sui/utils";
import { ObjectId } from "@unconfirmed/sui-effect";

export function partyType(partyPackageId: string): string {
  return normalizeStructTag(`${partyPackageId}::party::Party`);
}

export function derivePartyAdminCapId(partyId: string, partyPackageId: string): ObjectId {
  return ObjectId.make(
    deriveObjectID(partyId, `${partyPackageId}::party::PartyAdminCapKey`, bcs.Address.serialize(partyId).toBytes()),
  );
}

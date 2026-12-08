// Copyright (c) Miso Labs, Inc.
// SPDX-License-Identifier: Apache-2.0

import * as party from "./contracts/partyos/party.ts";

export interface BcsParser<T> {
  parse(bytes: Uint8Array): T;
}

export function decodeEvent<T>(codec: BcsParser<T>, bytes: Uint8Array): T {
  return codec.parse(bytes);
}

function decoder<T>(codec: BcsParser<T>) {
  return (bytes: Uint8Array): T => decodeEvent(codec, bytes);
}

export const partyEventParsers = {
  core: {
    partyCreated: decoder(party.PartyCreatedEvent),
    partyNameSet: decoder(party.PartyNameSetEvent),
    partyGroupInviteCreated: decoder(party.PartyGroupInviteCreatedEvent),
    partyGroupMembershipAccepted: decoder(party.PartyGroupMembershipAcceptedEvent),
    partyGroupInviteDeclined: decoder(party.PartyGroupInviteDeclinedEvent),
    partyGroupInviteRevoked: decoder(party.PartyGroupInviteRevokedEvent),
    partyGroupMembershipLeft: decoder(party.PartyGroupMembershipLeftEvent),
    partyGroupMembershipRemoved: decoder(party.PartyGroupMembershipRemovedEvent),
  },
} as const;

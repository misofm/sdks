// Copyright (c) Miso Labs, Inc.
// SPDX-License-Identifier: Apache-2.0

import type { Recipe } from "@unconfirmed/sui-effect";
import * as party from "./contracts/partyos/party.ts";

/**
 * @deprecated Renamed to `Recipe` (from `sui-effect`). Kept as a type alias
 * for source compatibility with `@misofm/platform` (converted separately,
 * see misofm/sdks#35), which imports the old name.
 */
export type TxThunk = Recipe;

export interface CreatePartyParams {
  name: string;
  recipient: string;
  partyPackageId: string;
}

export function createIndividualParty(params: CreatePartyParams): Recipe {
  return (tx) => {
    const kind = tx.add(party.newIndividualKind({ package: params.partyPackageId }));
    const res = tx.add(party._new({ package: params.partyPackageId, arguments: [kind, params.name] }));
    tx.add(party.share({ package: params.partyPackageId, arguments: [res[0]!, res[1]!] }));
    tx.transferObjects([res[1]!], params.recipient);
  };
}

export function createGroupParty(params: CreatePartyParams): Recipe {
  return (tx) => {
    const kind = tx.add(party.newGroupKind({ package: params.partyPackageId }));
    const res = tx.add(party._new({ package: params.partyPackageId, arguments: [kind, params.name] }));
    tx.add(party.share({ package: params.partyPackageId, arguments: [res[0]!, res[1]!] }));
    tx.transferObjects([res[1]!], params.recipient);
  };
}

export interface InvitePartyParams {
  groupId: string;
  groupCapId: string;
  memberId: string;
  partyPackageId: string;
}

export function inviteParty(params: InvitePartyParams): Recipe {
  return (tx) => {
    tx.add(party.inviteParty({
      package: params.partyPackageId,
      arguments: [params.groupId, params.memberId, params.groupCapId],
    }));
  };
}

export interface AcceptInviteParams {
  groupId: string;
  memberId: string;
  memberCapId: string;
  partyPackageId: string;
}

export function acceptInvite(params: AcceptInviteParams): Recipe {
  return (tx) => {
    tx.add(party.acceptInvite({
      package: params.partyPackageId,
      arguments: [params.groupId, params.memberId, params.memberCapId],
    }));
  };
}

export interface DeclineInviteParams {
  groupId: string;
  memberId: string;
  memberCapId: string;
  partyPackageId: string;
}

export function declineInvite(params: DeclineInviteParams): Recipe {
  return (tx) => {
    tx.add(party.declineInvite({
      package: params.partyPackageId,
      arguments: [params.groupId, params.memberId, params.memberCapId],
    }));
  };
}

export interface RevokeInviteParams {
  groupId: string;
  memberId: string;
  groupCapId: string;
  partyPackageId: string;
}

export function revokeInvite(params: RevokeInviteParams): Recipe {
  return (tx) => {
    tx.add(party.revokeInvite({
      package: params.partyPackageId,
      arguments: [params.groupId, params.memberId, params.groupCapId],
    }));
  };
}

export interface LeaveGroupParams {
  groupId: string;
  memberId: string;
  memberCapId: string;
  partyPackageId: string;
}

export function leaveGroup(params: LeaveGroupParams): Recipe {
  return (tx) => {
    tx.add(party.leave({
      package: params.partyPackageId,
      arguments: [params.groupId, params.memberId, params.memberCapId],
    }));
  };
}

export interface RemoveMemberParams {
  groupId: string;
  groupCapId: string;
  memberId: string;
  partyPackageId: string;
}

export function removeMember(params: RemoveMemberParams): Recipe {
  return (tx) => {
    tx.add(party.removeMember({
      package: params.partyPackageId,
      arguments: [params.groupId, params.groupCapId, params.memberId],
    }));
  };
}

export interface SetNameParams {
  partyId: string;
  capId: string;
  name: string;
  partyPackageId: string;
}

export function setName(params: SetNameParams): Recipe {
  return (tx) => {
    tx.add(party.setName({
      package: params.partyPackageId,
      arguments: [params.partyId, params.capId, params.name],
    }));
  };
}

// Copyright (c) Miso Labs, Inc.
// SPDX-License-Identifier: Apache-2.0

import * as rolesMod from "../../contracts/party_roles/party_roles.ts";
import type { Recipe } from "@unconfirmed/sui-effect";

export type CanonicalRole =
  | "artist"
  | "producer"
  | "dj"
  | "composer"
  | "songwriter"
  | "band"
  | "label"
  | "collective";

export type Role = { kind: CanonicalRole } | { kind: "custom"; name: string };

const CANONICAL_CTORS = {
  artist: rolesMod.artist,
  producer: rolesMod.producer,
  dj: rolesMod.dj,
  composer: rolesMod.composer,
  songwriter: rolesMod.songwriter,
  band: rolesMod.band,
  label: rolesMod.label,
  collective: rolesMod.collective,
} as const;

function buildRole(tx: Parameters<Recipe>[0], role: Role, pkg: string) {
  if (role.kind === "custom") {
    return tx.add(rolesMod.custom({ package: pkg, arguments: [role.name] }));
  }
  return tx.add(CANONICAL_CTORS[role.kind]({ package: pkg }));
}

export interface AddRoleParams {
  partyId: string;
  capId: string;
  role: Role;
  partyRolesPackageId: string;
}

export function addRole(params: AddRoleParams): Recipe {
  return (tx) => {
    const role = buildRole(tx, params.role, params.partyRolesPackageId);
    tx.add(
      rolesMod.addRole({ package: params.partyRolesPackageId, arguments: [params.partyId, params.capId, role] }),
    );
  };
}

export interface RemoveRoleParams {
  partyId: string;
  capId: string;
  role: Role;
  partyRolesPackageId: string;
}

export function removeRole(params: RemoveRoleParams): Recipe {
  return (tx) => {
    const role = buildRole(tx, params.role, params.partyRolesPackageId);
    tx.add(
      rolesMod.removeRole({ package: params.partyRolesPackageId, arguments: [params.partyId, params.capId, role] }),
    );
  };
}

export interface ClearRolesParams {
  partyId: string;
  capId: string;
  partyRolesPackageId: string;
}

export function clearRoles(params: ClearRolesParams): Recipe {
  return (tx) => {
    tx.add(rolesMod.clearRoles({ package: params.partyRolesPackageId, arguments: [params.partyId, params.capId] }));
  };
}

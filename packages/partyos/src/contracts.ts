// Copyright (c) Miso Labs, Inc.
// SPDX-License-Identifier: Apache-2.0

import * as rawParty from "./contracts/partyos/party.ts";

type PublicModule<M extends object, K extends readonly (keyof M)[]> = Omit<M, K[number]>;
function withoutUnsafeCalls<M extends object, K extends readonly (keyof M)[]>(
  module: M,
  keys: K,
): PublicModule<M, K> {
  return Object.fromEntries(
    Object.entries(module).filter(([key]) => !keys.includes(key as keyof M)),
  ) as PublicModule<M, K>;
}

export const PARTY_REF_RETURNING_CALLS = ["groupMembers", "uid", "uidMut"] as const;

export const party = withoutUnsafeCalls(rawParty, PARTY_REF_RETURNING_CALLS);

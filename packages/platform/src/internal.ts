// Copyright (c) Miso Labs, Inc.
// SPDX-License-Identifier: Apache-2.0

import type { Transaction, TransactionArgument } from "@mysten/sui/transactions";

export const OPTION_NONE = "0x1::option::none";
export const OPTION_SOME = "0x1::option::some";

export function unencryptedWalrusBlob(
  tx: Transaction,
  oriPackageId: string,
  blobId: bigint | string,
): TransactionArgument {
  const confidentiality = tx.moveCall({
    target: `${oriPackageId}::confidentiality::new_unencrypted`,
  });
  return tx.moveCall({
    target: `${oriPackageId}::data::new_blob`,
    arguments: [tx.pure.u256(blobId), confidentiality],
  });
}

export function immutableSnapshot<T>(value: T): T {
  if (Array.isArray(value)) {
    return Object.freeze(value.map((item) => immutableSnapshot(item))) as T;
  }
  if (value && typeof value === "object") {
    const prototype = Object.getPrototypeOf(value);
    if (prototype !== Object.prototype && prototype !== null) return value;
    return Object.freeze(
      Object.fromEntries(
        Object.entries(value).map(([key, item]) => [
          key,
          immutableSnapshot(item),
        ]),
      ),
    ) as T;
  }
  return value;
}

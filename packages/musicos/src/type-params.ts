// Copyright (c) Miso Labs, Inc.
// SPDX-License-Identifier: Apache-2.0

export function extractTypeParam(objectType: string): string {
  const match = objectType.match(/<(.+)>$/);
  if (!match?.[1])
    throw new Error(`Could not extract type parameter from: ${objectType}`);
  return match[1];
}

export function extractTypeParams2(objectType: string): [string, string] {
  const inner = extractTypeParam(objectType);
  let depth = 0;
  for (let i = 0; i < inner.length; i++) {
    const ch = inner[i];
    if (ch === "<") depth++;
    else if (ch === ">") depth--;
    else if (ch === "," && depth === 0)
      return [inner.slice(0, i).trim(), inner.slice(i + 1).trim()];
  }
  throw new Error(`Expected two type parameters in: ${objectType}`);
}

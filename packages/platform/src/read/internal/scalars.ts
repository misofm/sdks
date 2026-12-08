// Copyright (c) Miso Labs, Inc.
// SPDX-License-Identifier: Apache-2.0

export type NumericLike = bigint | number | string | null | undefined;

export function u64(v: NumericLike): string {
  return u64OrNull(v) ?? "0";
}

export function u64OrNull(v: NumericLike): string | null {
  if (v == null) return null;
  if (typeof v === "bigint") return v >= 0n ? v.toString() : null;
  if (typeof v === "number") {
    return Number.isSafeInteger(v) && v >= 0 ? BigInt(v).toString() : null;
  }
  const s = v.trim();
  return /^\d+$/.test(s) ? BigInt(s).toString() : null;
}

export function msOrNull(v: NumericLike): number | null {
  const s = u64OrNull(v);
  if (s === null) return null;
  const n = Number(s);
  return Number.isSafeInteger(n) ? n : null;
}

export function ms(v: NumericLike): number {
  return msOrNull(v) ?? 0;
}

export function int(v: NumericLike): number {
  if (typeof v === "number" && Number.isFinite(v)) return Math.trunc(v);
  if (typeof v === "bigint") return Number(v);
  if (typeof v === "string" && /^-?\d+$/.test(v.trim())) return Number(v.trim());
  return 0;
}

export function gte(a: string, b: string): boolean {
  return BigInt(a) >= BigInt(b);
}

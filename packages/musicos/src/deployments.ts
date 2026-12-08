// Copyright (c) Miso Labs, Inc.
// SPDX-License-Identifier: Apache-2.0

import { Effect } from "effect";
import { normalizeSuiAddress } from "@mysten/sui/utils";
import { MusicosDeploymentInvalid } from "./errors.ts";

export type MisoNetwork = "mainnet" | "testnet";

const CANONICAL_MISO_PACKAGE_NAMES = ["musicos"] as const;

export const MISO_PACKAGE_NAMES = Object.freeze([
  ...CANONICAL_MISO_PACKAGE_NAMES,
]) as readonly [...typeof CANONICAL_MISO_PACKAGE_NAMES];

export type MisoPackageName = (typeof CANONICAL_MISO_PACKAGE_NAMES)[number];

export type MisoDeployment = Readonly<Record<MisoPackageName, string>>;

export interface MisoProtocolDeployment {
  readonly packageId: string;
}

export function normalizeMisoProtocolDeployment(
  deployment: unknown,
): MisoProtocolDeployment {
  if (!deployment || typeof deployment !== "object" || Array.isArray(deployment)) {
    throw new Error("@misofm/musicos: core deployment must be an object with a normalized Miso package ID.");
  }
  const packageId = (deployment as { packageId?: unknown }).packageId;
  if (typeof packageId !== "string") {
    throw new Error("@misofm/musicos: core deployment is missing a Miso package ID.");
  }
  let normalized: string;
  try {
    normalized = normalizeSuiAddress(packageId);
  } catch {
    throw new Error("@misofm/musicos: core deployment package ID is not a valid Sui address.");
  }
  if (packageId !== normalized) {
    throw new Error(
      `@misofm/musicos: core deployment package ID must be normalized (${normalized}).`,
    );
  }
  return Object.freeze({ packageId });
}

export const MISO_DEPLOYMENTS = Object.freeze({
  mainnet: Object.freeze({
    musicos: "0x4c5c399d34fc60c34acd5008db032c213c04f76b9c07444e52b1133d5d006728",
  } as const),
  testnet: Object.freeze({
    musicos: "0x02dda3f548d9d38a9122a714663b4d304dad03499879f270f5769bc96e235c67",
  } as const),
} as const) satisfies Partial<
  Record<MisoNetwork, MisoDeployment>
>;

/**
 * @deprecated Use `MISO_DEPLOYMENTS`. This alias preserves source compatibility
 * for callers that still use the former protocol-only constant name.
 */
export const MISO_PROTOCOL_DEPLOYMENTS = MISO_DEPLOYMENTS;

export function getMisoDeployment(network: string): MisoDeployment {
  const deployment = (
    MISO_DEPLOYMENTS as Partial<Record<string, MisoDeployment>>
  )[network];
  if (!deployment) {
    throw new Error(
      `@misofm/musicos: no verified Miso deployment is bundled for network "${network}". ` +
        "Inject the exact post-publish manifest or pass an explicit deployment; historic package IDs are rejected.",
    );
  }
  return normalizeMisoDeployment(deployment);
}

export function protocolDeployment(
  deployment: MisoDeployment,
): MisoProtocolDeployment {
  return normalizeMisoProtocolDeployment({ packageId: normalizeMisoDeployment(deployment).musicos });
}

export function getMisoProtocolDeployment(
  network: string,
): MisoProtocolDeployment {
  return protocolDeployment(getMisoDeployment(network));
}

export function assertMisoDeployment(
  deployment: unknown,
): asserts deployment is MisoDeployment {
  if (!deployment || typeof deployment !== "object" || Array.isArray(deployment)) {
    throw new Error(
      `@misofm/musicos: deployment must be an object with exactly ${CANONICAL_MISO_PACKAGE_NAMES.length} Miso package IDs.`,
    );
  }
  const entries = deployment as Record<string, unknown>;
  const keys = Object.keys(entries);
  const unexpected = keys.filter((key) => !CANONICAL_MISO_PACKAGE_NAMES.includes(key as MisoPackageName));
  if (unexpected.length > 0 || keys.length !== CANONICAL_MISO_PACKAGE_NAMES.length) {
    throw new Error(
      `@misofm/musicos: deployment must contain exactly these package IDs: ${CANONICAL_MISO_PACKAGE_NAMES.join(", ")}.`,
    );
  }
  const seenPackageIds = new Set<string>();
  for (const name of CANONICAL_MISO_PACKAGE_NAMES) {
    const packageId = entries[name];
    if (typeof packageId !== "string") {
      throw new Error(
        `@misofm/musicos: deployment is missing package ID for "${name}". ` +
          "Use a complete manifest from the fresh verified immutable admin-cli publish record.",
      );
    }
    let normalized: string;
    try {
      normalized = normalizeSuiAddress(packageId);
    } catch {
      throw new Error(`@misofm/musicos: deployment package ID for "${name}" is not a valid Sui address.`);
    }
    if (packageId !== normalized) {
      throw new Error(
        `@misofm/musicos: deployment package ID for "${name}" must be normalized (${normalized}).`,
      );
    }
    if (seenPackageIds.has(packageId)) {
      throw new Error(
        `@misofm/musicos: deployment package ID for "${name}" duplicates another package. ` +
          "A publish manifest must bind every package to its own address.",
      );
    }
    seenPackageIds.add(packageId);
  }
}

export function normalizeMisoDeployment(deployment: unknown): MisoDeployment {
  assertMisoDeployment(deployment);
  return Object.freeze(
    Object.fromEntries(CANONICAL_MISO_PACKAGE_NAMES.map((name) => [name, deployment[name]])),
  ) as MisoDeployment;
}

export function validateMisoDeployment(deployment: unknown): Effect.Effect<MisoDeployment, MusicosDeploymentInvalid> {
  return Effect.try({
    try: () => normalizeMisoDeployment(deployment),
    catch: (cause) => new MusicosDeploymentInvalid({ message: cause instanceof Error ? cause.message : String(cause) }),
  });
}

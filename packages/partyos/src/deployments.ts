// Copyright (c) Miso Labs, Inc.
// SPDX-License-Identifier: Apache-2.0

import { Effect } from "effect";
import { normalizeSuiAddress } from "@mysten/sui/utils";
import { PartyosDeploymentError } from "./errors.ts";

export type PartyosNetwork = "mainnet" | "testnet";

const CANONICAL_PARTYOS_PACKAGE_NAMES = ["partyos"] as const;

export type PartyosPackageName = (typeof CANONICAL_PARTYOS_PACKAGE_NAMES)[number];

export type PartyDeployment = Readonly<Record<PartyosPackageName, string>> & {
  readonly typeOrigin?: string;
};

export const PARTYOS_DEPLOYMENTS = Object.freeze({
  mainnet: Object.freeze({
    partyos: "0x8625400639b03bcb16478721d1d6992a719f230000bfcee426f5c760e082b173",
  } as const),
  testnet: Object.freeze({
    partyos: "0x4193ae54fa991730b97cc322aa210ce6e7096fe2e5d6ab717a267e1791803ee7",
  } as const),
} as const) satisfies Partial<Record<PartyosNetwork, PartyDeployment>>;

export function getPartyDeployment(network: string): PartyDeployment {
  const deployment = (PARTYOS_DEPLOYMENTS as Partial<Record<string, PartyDeployment>>)[network];
  if (!deployment) {
    throw new Error(
      `@misofm/partyos: no verified PartyOS deployment is bundled for network "${network}". ` +
        "Inject the exact post-publish manifest or pass an explicit deployment; historic package IDs are rejected.",
    );
  }
  return normalizePartyDeployment(deployment);
}

const OPTIONAL_DEPLOYMENT_KEYS = ["typeOrigin"] as const;

function assertNormalizedAddress(value: string, label: string): void {
  let normalized: string;
  try {
    normalized = normalizeSuiAddress(value);
  } catch {
    throw new Error(`@misofm/partyos: ${label} is not a valid Sui address.`);
  }
  if (value !== normalized) {
    throw new Error(`@misofm/partyos: ${label} must be normalized (${normalized}).`);
  }
}

export function assertPartyDeployment(deployment: unknown): asserts deployment is PartyDeployment {
  const allowedKeys: readonly string[] = [...CANONICAL_PARTYOS_PACKAGE_NAMES, ...OPTIONAL_DEPLOYMENT_KEYS];
  const shapeError = () =>
    new Error(
      `@misofm/partyos: deployment must be an object with exactly these package IDs: ${CANONICAL_PARTYOS_PACKAGE_NAMES.join(", ")}, and may optionally carry "typeOrigin".`,
    );
  if (!deployment || typeof deployment !== "object" || Array.isArray(deployment)) {
    throw shapeError();
  }
  const entries = deployment as Record<string, unknown>;
  const keys = Object.keys(entries);
  const unexpected = keys.filter((key) => !allowedKeys.includes(key));
  const missing = CANONICAL_PARTYOS_PACKAGE_NAMES.filter((name) => !keys.includes(name));
  if (unexpected.length > 0 || missing.length > 0) {
    throw shapeError();
  }
  for (const name of CANONICAL_PARTYOS_PACKAGE_NAMES) {
    const packageId = entries[name];
    if (typeof packageId !== "string") {
      throw new Error(`@misofm/partyos: deployment is missing package ID for "${name}".`);
    }
    assertNormalizedAddress(packageId, `deployment package ID for "${name}"`);
  }
  if (entries["typeOrigin"] !== undefined) {
    if (typeof entries["typeOrigin"] !== "string") {
      throw new Error('@misofm/partyos: deployment\'s "typeOrigin" must be a string.');
    }
    assertNormalizedAddress(entries["typeOrigin"], 'deployment\'s "typeOrigin"');
  }
}

export function normalizePartyDeployment(deployment: unknown): PartyDeployment {
  assertPartyDeployment(deployment);
  const typeOrigin = deployment.typeOrigin;
  return Object.freeze({
    ...Object.fromEntries(CANONICAL_PARTYOS_PACKAGE_NAMES.map((name) => [name, deployment[name]])),
    ...(typeOrigin === undefined ? {} : { typeOrigin }),
  }) as PartyDeployment;
}

export const validatePartyDeployment = Effect.fn("validatePartyDeployment")(function* (
  input: unknown,
): Effect.fn.Return<PartyDeployment, PartyosDeploymentError> {
  return yield* Effect.try({
    try: () => normalizePartyDeployment(input),
    catch: (cause) =>
      new PartyosDeploymentError({ message: cause instanceof Error ? cause.message : String(cause) }),
  });
});

// Copyright (c) Miso Labs, Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, test } from "bun:test";
import { Transaction } from "@mysten/sui/transactions";
import { Ed25519Keypair } from "@mysten/sui/keypairs/ed25519";
import { normalizeSuiObjectId } from "@mysten/sui/utils";
import type { SuiClientTypes } from "@mysten/sui/client";
import { Effect, Layer, Option } from "effect";
import { ExtensionNotReady, KNOWN_CHAIN_IDS, ObjectId, SuiGraphQL } from "@unconfirmed/sui-effect";
import { FakeOutcome, SuiCoreFake, type FakeObject } from "@unconfirmed/sui-effect/testing";
import { Signer } from "@unconfirmed/sui-effect/tx";
import { SuiExtension } from "@unconfirmed/sui-effect/extension";
import { party as partyCoreContracts } from "@misofm/partyos/contracts";
import { createComposition, type CreateCompositionParams } from "@misofm/musicos/transactions";
import * as musicosReleaseContract from "@misofm/musicos/contracts/musicos/release";
import { ProfileKey as ProfileKeyBcs, Profile as ProfileBcs } from "../src/contracts/party_profile/party_profile.ts";
import { purchaseRecord } from "../src/pressing.ts";
import { miso, MisoNetworkMismatchError, MisoPlatformDeploymentInvalidError } from "../src/client.ts";
import { Miso } from "../src/Miso.ts";
import { MISO_PLATFORM_DEPLOYMENTS } from "../src/deployments.ts";
import { RecordSalesUnavailableError } from "../src/errors.ts";
import type { MisoPlatformDeployment } from "../src/deployments.ts";

const BUNDLED_TESTNET = MISO_PLATFORM_DEPLOYMENTS.testnet;
const REAL_TESTNET_CHAIN_ID = KNOWN_CHAIN_IDS["testnet"]!;
const A = `0x${"11".repeat(32)}`;
const TESTNET: MisoPlatformDeployment = {
  ...BUNDLED_TESTNET,
  recordSales: {
    status: "available",
    recordPackageId: A,
    recordShopPackageId: `0x${"22".repeat(32)}`,
  },
};

interface Call {
  package?: string;
  module: string;
  function: string;
}
function moveCalls(tx: Transaction): Call[] {
  return (tx.getData().commands as Array<{ $kind: string; MoveCall?: Call }>)
    .filter((command) => command.$kind === "MoveCall")
    .map((command) => command.MoveCall!);
}

describe("client.$extend(miso()): warm registration", () => {
  test("nested namespaces are reachable immediately, and a platform tx fragment composes with a party fragment in one PTB", async () => {
    const fake = await Effect.runPromise(
      Effect.provide(SuiCoreFake, SuiCoreFake.layer({ network: "testnet", chainId: REAL_TESTNET_CHAIN_ID })),
    );
    const client = fake.client.$extend(miso({ deployment: TESTNET }));

    expect(client.miso.deployment.network).toBe("testnet");
    expect(typeof client.miso.protocol.getReleaseById).toBe("function");
    expect(typeof client.miso.party.getPartyById).toBe("function");
    expect(client.miso.party.bcs.PartyProfileClearedEvent).toBeDefined();
    expect(client.miso.bcs.PressingCreatedEvent).toBeDefined();

    const tx = new Transaction();
    client.miso.tx.purchaseRecord({
      releaseId: A,
      edition: 1,
      currencyType: "0x2::sui::SUI",
      paymentAmount: "10",
      expectedPricing: { kind: "fixed", amount: "10" },
      recipient: A,
    })(tx);
    client.miso.party.tx.setProfile({ partyId: A, capId: A, bioShort: "hi" })(tx);

    const calls = moveCalls(tx);
    expect(calls.some((call) => call.function === "purchase")).toBe(true);
    expect(calls.some((call) => call.module === "party_profile" && call.function === "set_profile")).toBe(true);

    await client.miso.dispose();
  });
});

describe("client.$extend(...): a cold (non-warm) registration and $ready()", () => {
  test("a synchronous member throws ExtensionNotReady before $ready(), and is real after", async () => {
    const fake = await Effect.runPromise(
      Effect.provide(SuiCoreFake, SuiCoreFake.layer({ network: "testnet", chainId: REAL_TESTNET_CHAIN_ID })),
    );
    const client = fake.client.$extend(
      SuiExtension.fromService(Miso, { name: "miso", layer: Miso.layer(TESTNET).pipe(Layer.provide(SuiGraphQL.layerUnavailable)) }),
    );

    expect(typeof client.miso.chainId).toBe("function");
    expect(() => String(client.miso.chainId)).toThrow(ExtensionNotReady);

    await client.miso.$ready();
    expect(typeof client.miso.chainId).not.toBe("function");
    expect(client.miso.chainId).toBe(REAL_TESTNET_CHAIN_ID);
    expect(client.miso.ids.pressing(A, 1)).toMatch(/^0x[0-9a-f]{64}$/);
    expect(client.miso.ids.genre("ROCK")).toMatch(/^0x[0-9a-f]{64}$/);

    await client.miso.dispose();
  });
});

describe("client.$extend(miso()): a submit-on-behalf member through Tx.run", () => {
  test("createShareCurrency: two Tx.run's (publish, then initialize), scripted execute", async () => {
    const keypair = Ed25519Keypair.fromSecretKey(new Uint8Array(32).fill(7));
    const signer = Signer.fromKeypair(keypair);
    const owner = { $kind: "AddressOwner", AddressOwner: signer.address } as const;
    const padded = (suffix: string) => `0x${"0".repeat(64 - suffix.length)}${suffix}`;
    const PKG = padded("aa1");
    const CURRENCY_ID = padded("cc1");
    const TREASURY_ID = padded("991");

    const coinRegistryObject: FakeObject = {
      objectId: normalizeSuiObjectId("0xc"),
      type: "0x2::coin_registry::CoinRegistry",
      version: 1n,
      content: new Uint8Array(),
      owner: { $kind: "Shared", Shared: { initialSharedVersion: 1n } } as unknown as SuiClientTypes.ObjectOwner,
    };
    const fake = await Effect.runPromise(
      Effect.provide(
        SuiCoreFake,
        SuiCoreFake.layer({
          network: "testnet",
          chainId: REAL_TESTNET_CHAIN_ID,
          objects: [coinRegistryObject],
          execute: [
            FakeOutcome.succeed({ created: [{ objectId: PKG, type: "package", version: 2n, outputState: "PackageWrite" }] }),
            FakeOutcome.succeed({
              created: [
                { objectId: CURRENCY_ID, type: `0x2::coin_registry::Currency<${PKG}::share::Share>`, version: 2n, owner },
                { objectId: TREASURY_ID, type: `0x2::coin::TreasuryCap<${PKG}::share::Share>`, version: 2n, owner },
              ],
            }),
          ],
        }),
      ),
    );
    const client = fake.client.$extend(miso({ deployment: TESTNET }));

    const currency = await client.miso.createShareCurrency({ name: "Test Share", description: "d" }, { signer });
    expect(currency.packageId).toBe(PKG);
    expect(currency.currencyId).toBe(CURRENCY_ID);
    expect(currency.treasuryCapId).toBe(TREASURY_ID);
    expect(typeof currency.gasUsed).toBe("bigint");

    await client.miso.dispose();
  });
});

describe("client.$extend(miso()): error identity through the face", () => {
  test("a rejection is the original tagged error instance, _tag preserved", async () => {
    const withoutSales: MisoPlatformDeployment = {
      ...TESTNET,
      recordSales: { status: "unavailable", reason: "test fixture" },
    };
    const fake = await Effect.runPromise(
      Effect.provide(SuiCoreFake, SuiCoreFake.layer({ network: "testnet", chainId: REAL_TESTNET_CHAIN_ID })),
    );
    const client = fake.client.$extend(miso({ deployment: withoutSales }));

    await expect(client.miso.getPressing(A)).rejects.toMatchObject({ _tag: "RecordSalesUnavailableError" });
    await expect(client.miso.getPressing(A)).rejects.toBeInstanceOf(RecordSalesUnavailableError);

    const partyRejection = await client.miso.party.getPartyById(ObjectId.make(A)).catch((error: unknown) => error);
    expect((partyRejection as { _tag: string })._tag).toBe("partyos/PartyNotFound");

    await client.miso.dispose();
  });

  test("core party reads resolve through the real converted Partyos service", async () => {
    const fake = await Effect.runPromise(
      Effect.provide(
        SuiCoreFake,
        SuiCoreFake.layer({
          network: "testnet",
          chainId: REAL_TESTNET_CHAIN_ID,
          objects: [
            {
              objectId: A,
              type: `${TESTNET.partyos.partyos}::party::Party`,
              version: 1n,
              content: partyCoreContracts.Party.serialize({ id: A, kind: { Individual: true }, name: "Test Party", created_at_ms: 1n }).toBytes(),
            },
          ],
        }),
      ),
    );
    const client = fake.client.$extend(miso({ deployment: TESTNET }));

    const party = await client.miso.party.getPartyById(ObjectId.make(A));
    expect(party).toMatchObject({ id: A, kind: "individual", name: "Test Party" });

    await client.miso.dispose();
  });
});

describe("the network-mismatch path at layer build", () => {
  test("warm (miso()'s default): a mismatch throws synchronously at $extend", async () => {
    const fake = await Effect.runPromise(
      Effect.provide(SuiCoreFake, SuiCoreFake.layer({ network: "mainnet", chainId: KNOWN_CHAIN_IDS["mainnet"]! })),
    );
    expect(() => fake.client.$extend(miso({ deployment: TESTNET }))).toThrow(MisoNetworkMismatchError);
  });

  test("lazy (no warm): a mismatch rejects the first call instead", async () => {
    const fake = await Effect.runPromise(
      Effect.provide(SuiCoreFake, SuiCoreFake.layer({ network: "mainnet", chainId: KNOWN_CHAIN_IDS["mainnet"]! })),
    );
    const client = fake.client.$extend(
      SuiExtension.fromService(Miso, { name: "miso", layer: Miso.layer(TESTNET).pipe(Layer.provide(SuiGraphQL.layerUnavailable)) }),
    );

    const rejection = await client.miso.ready().catch((error: unknown) => error);
    expect(rejection).toBeInstanceOf(MisoNetworkMismatchError);
    expect((rejection as MisoNetworkMismatchError)._tag).toBe("MisoNetworkMismatchError");

    await client.miso.dispose();
  });
});

describe("miso() on an unbundled network (B5/B6, misofm/sdks#35 verification)", () => {
  test("no explicit deployment: getMisoPlatformDeployment's plain throw becomes a typed MisoPlatformDeploymentInvalidError", async () => {
    const fake = await Effect.runPromise(
      Effect.provide(SuiCoreFake, SuiCoreFake.layer({ network: "devnet", chainId: "devnet-chain-id" })),
    );
    expect(() => fake.client.$extend(miso({ chainId: "devnet-chain-id" }))).toThrow(MisoPlatformDeploymentInvalidError);
  });

  test("an explicit deployment's own chainIdentifier is enough for warm — no options.chainId needed", async () => {
    const custom: MisoPlatformDeployment = { ...TESTNET, network: "devnet" as MisoPlatformDeployment["network"], chainIdentifier: "custom-devnet-chain" };
    const fake = await Effect.runPromise(
      Effect.provide(SuiCoreFake, SuiCoreFake.layer({ network: "devnet", chainId: "custom-devnet-chain" })),
    );
    const client = fake.client.$extend(miso({ deployment: custom }));
    expect(client.miso.deployment.network as string).toBe("devnet");
    expect(client.miso.chainId).toBe("custom-devnet-chain");

    await client.miso.dispose();
  });
});

describe("B4 (misofm/sdks#35 verification): the old facade surface, walked", () => {
  test("every documented client.miso.* name exists, with the right kind", async () => {
    const fake = await Effect.runPromise(
      Effect.provide(SuiCoreFake, SuiCoreFake.layer({ network: "testnet", chainId: REAL_TESTNET_CHAIN_ID })),
    );
    const client = fake.client.$extend(miso({ deployment: TESTNET }));

    for (const name of ["getPressing", "getListing", "getRecord", "getSale"] as const) {
      expect(typeof client.miso[name]).toBe("function");
    }
    for (const name of ["pressing", "pressingAdminCap", "record", "listing", "sale", "vault", "vaultAdminCap", "genre"] as const) {
      expect(typeof client.miso.ids[name]).toBe("function");
    }
    for (const name of [
      "purchaseRecord", "openPressing", "openListing", "authorizeRecordShop", "revokeRecordShop", "setListingPrice", "setListingState",
      "publishShareCurrency", "initializeShareCurrency",
      "publishComposition", "publishRecording", "publishCompositionAndRecording", "publishRelease", "publishReleaseGraph",
      "setReleaseKind", "setReleaseDescription", "setReleaseGenres", "clearReleaseGenres", "setReleaseDspLinks",
      "addReleaseCredit", "setReleaseCover", "setReleaseTrackCover",
      "setRecordingStreamingTranscode", "unsetRecordingStreamingTranscode", "setRecordingGenres", "clearRecordingGenres",
    ] as const) {
      expect(typeof client.miso.tx[name]).toBe("function");
    }
    expect(typeof client.miso.call).toBe("object");
    expect(typeof client.miso.bcs).toBe("object");
    expect(typeof client.miso.vault).toBe("object");
    expect(typeof client.miso.deployment).toBe("object");
    for (const name of ["createShareCurrency", "publishShareCurrencies", "initializeShareCurrencies", "publishCatalog"] as const) {
      expect(typeof client.miso[name]).toBe("function");
    }
    expect(typeof client.miso.protocol).toBe("object");
    expect(typeof client.miso.party).toBe("object");
    expect(typeof client.miso.ready).toBe("function");
    expect(typeof client.miso.read).toBe("object");
    expect(typeof client.miso.events).toBe("object");

    await client.miso.dispose();
  });

  test("dispose() then reuse: the face rebuilds a fresh runtime lazily", async () => {
    const fake = await Effect.runPromise(
      Effect.provide(SuiCoreFake, SuiCoreFake.layer({ network: "testnet", chainId: REAL_TESTNET_CHAIN_ID })),
    );
    const client = fake.client.$extend(miso({ deployment: TESTNET }));
    expect(client.miso.ids.pressing(A, 1)).toMatch(/^0x[0-9a-f]{64}$/);
    expect(client.miso.chainId).toBe(REAL_TESTNET_CHAIN_ID);

    await client.miso.dispose();
    expect(client.miso.chainId).toBe(REAL_TESTNET_CHAIN_ID);
    expect(client.miso.ids.pressing(A, 1)).toMatch(/^0x[0-9a-f]{64}$/);

    await client.miso.ready();
    expect(client.miso.chainId).toBe(REAL_TESTNET_CHAIN_ID);
    expect(client.miso.ids.pressing(A, 1)).toMatch(/^0x[0-9a-f]{64}$/);

    await client.miso.dispose();
  });
});

describe("B4 (misofm/sdks#35 verification): protocol/party reads resolved through the face, and a musicos fragment composed with a platform one", () => {
  test("protocol.getReleaseById and party.getProfile resolve real values through the face, not just typeof", async () => {
    const RELEASE_ID = `0x${"77".repeat(32)}`;
    const PARTY_ID = `0x${"88".repeat(32)}`;
    const profileKeyBytes = ProfileKeyBcs.serialize([false]).toBytes();
    const profileFieldId = `0x${"99".repeat(32)}`;
    const keyTag = `${TESTNET.party.partyProfile}::party_profile::ProfileKey`;
    const valueTag = `${TESTNET.party.partyProfile}::party_profile::Profile`;

    const fake = await Effect.runPromise(
      Effect.provide(
        SuiCoreFake,
        SuiCoreFake.layer({
          network: "testnet",
          chainId: REAL_TESTNET_CHAIN_ID,
          objects: [
            {
              objectId: RELEASE_ID,
              type: `${TESTNET.protocol.musicos}::release::Release`,
              version: 1n,
              content: musicosReleaseContract.Release.serialize({
                id: RELEASE_ID,
                state: { Initialized: { registry_id: A, release_digest: [], nonce: "0" } },
                title: "Through The Face",
                tracks: [],
              }).toBytes(),
            },
          ],
          dynamicFields: {
            [PARTY_ID]: [
              {
                $kind: "DynamicField",
                fieldId: profileFieldId,
                type: `0x2::dynamic_field::Field<${keyTag}, ${valueTag}>`,
                name: { type: keyTag, bcs: profileKeyBytes },
                valueType: valueTag,
              },
            ],
          },
          dynamicFieldValues: {
            [profileFieldId]: {
              type: valueTag,
              bcs: ProfileBcs.serialize({ bio_short: "Solo artist", bio_long: null, country: null, languages: [] }).toBytes(),
            },
          },
        }),
      ),
    );
    const client = fake.client.$extend(miso({ deployment: TESTNET }));

    const release = await client.miso.protocol.getReleaseById(ObjectId.make(RELEASE_ID));
    expect(release.title).toBe("Through The Face");

    const profile = await client.miso.party.getProfile(PARTY_ID);
    expect(Option.isSome(profile)).toBe(true);
    expect(Option.getOrThrow(profile)).toMatchObject({ bioShort: "Solo artist" });

    await client.miso.dispose();
  });

  test("a musicos free-function fragment composes with a platform fragment in one PTB", () => {
    const tx = new Transaction();
    const compositionParams: CreateCompositionParams = {
      title: "Fragment Composition",
      royaltyRateBps: 500,
      misoPackageId: TESTNET.protocol.musicos,
      shareType: `${A}::share::Share`,
      shareCurrencyId: A,
      shareTreasuryCapId: A,
    };
    createComposition(tx, compositionParams);

    const sales = TESTNET.recordSales.status === "available" ? TESTNET.recordSales : undefined;
    if (!sales) throw new Error("test fixture: explicit Record sales must be available");
    purchaseRecord({
      releaseId: A,
      edition: 1,
      paymentAmount: "10",
      expectedPricing: { kind: "fixed", amount: "10" },
      currencyType: "0x2::sui::SUI",
      recipient: A,
      recordPackageId: sales.recordPackageId,
      recordShopPackageId: sales.recordShopPackageId,
    })(tx);

    const commands = (tx.getData().commands as Array<{ $kind: string; MoveCall?: { module: string; function: string } }>).filter(
      (c) => c.$kind === "MoveCall",
    );
    expect(commands.some((c) => c.MoveCall?.module === "composition")).toBe(true);
    expect(commands.some((c) => c.MoveCall?.function === "purchase")).toBe(true);
  });
});

// Copyright (c) Miso Labs, Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, test } from "bun:test";
import { ConfigProvider, Effect, Exit, Layer, Option, Cause } from "effect";
import { KNOWN_CHAIN_IDS } from "@unconfirmed/sui-effect";
import { layerTest } from "@unconfirmed/sui-effect/testing";
import { MusicosDeploymentInvalid } from "../src/errors.ts";
import { Musicos } from "../src/Musicos.ts";

const padded = (suffix: string) => `0x${"0".repeat(64 - suffix.length)}${suffix}`;
const CUSTOM_PACKAGE_ID = padded("c0ffee1");

describe("Musicos.layerConfig", () => {
  test("reads MUSICOS_PACKAGE_ID from a ConfigProvider, overriding the bundled manifest", async () => {
    const provider = ConfigProvider.fromEnvRecord({ MUSICOS_PACKAGE_ID: CUSTOM_PACKAGE_ID });
    const packageId = await Effect.runPromise(
      Effect.provide(
        Effect.map(Musicos, (m) => m.deployment.packageId),
        Layer.provide(Musicos.layerConfig, Layer.merge(layerTest(), ConfigProvider.layer(provider))),
      ),
    );
    expect(packageId).toBe(CUSTOM_PACKAGE_ID);
  });

  test("falls back to the bundled manifest when MUSICOS_PACKAGE_ID is unset", async () => {
    const provider = ConfigProvider.fromEnvRecord({});
    const exit = await Effect.runPromise(
      Effect.exit(
        Effect.provide(
          Effect.map(Musicos, (m) => m.deployment.packageId),
          Layer.provide(
            Musicos.layerConfig,
            Layer.merge(layerTest({ network: "testnet", chainId: KNOWN_CHAIN_IDS["testnet"]! }), ConfigProvider.layer(provider)),
          ),
        ),
      ),
    );
    expect(exit._tag).toBe("Success");
  });
});

describe("Musicos.layer(): the default (bundled) branch", () => {
  test("fails typed MusicosDeploymentInvalid at layer build for a network with no bundled manifest", async () => {
    const exit = await Effect.runPromise(
      Effect.exit(
        Effect.provide(Effect.map(Musicos, (m) => m.packageId), Layer.provide(Musicos.layer(), layerTest({ network: "localnet" }))),
      ),
    );
    expect(exit._tag).toBe("Failure");
    const error = Exit.isFailure(exit) ? Option.getOrUndefined(Cause.findErrorOption(exit.cause)) : undefined;
    expect(error).toBeInstanceOf(MusicosDeploymentInvalid);
    expect((error as MusicosDeploymentInvalid).outcome).toBe("not_applied");
  });

  test("picks the bundled manifest for a network this release verifies (testnet)", async () => {
    const packageId = await Effect.runPromise(
      Effect.provide(
        Effect.map(Musicos, (m) => m.packageId),
        Layer.provide(Musicos.layer(), layerTest({ network: "testnet", chainId: KNOWN_CHAIN_IDS["testnet"]! })),
      ),
    );
    expect(typeof packageId).toBe("string");
  });
});

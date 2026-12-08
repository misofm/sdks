// Copyright (c) Miso Labs, Inc.
// SPDX-License-Identifier: Apache-2.0

import { fromBase64, fromHex, toBase64 } from "@mysten/sui/utils";
import { update_constants } from "@mysten/move-bytecode-template";
import { Effect } from "effect";
import { ObjectId, UnexpectedEffects, type Executed, type Sui, type SuiAddress } from "@unconfirmed/sui-effect";
import { Tx, type RunError, type Signer } from "@unconfirmed/sui-effect/tx";

import { publishShareCurrency, initializeShareCurrency, type PackageBytecode } from "./transactions.ts";
import { SHARE_TEMPLATE } from "./share-template.ts";

const PUBLISHES_PER_PTB = 5;
const INITS_PER_PTB = 10;

const CURRENCY_TYPE = "0x2::coin_registry::Currency";
const TREASURY_CAP_TYPE = "0x2::coin::TreasuryCap";

export interface ShareCurrency {
  packageId: string;
  currencyId: string;
  shareType: string;
  treasuryCapId: string;
  gasUsed: bigint;
}

export interface ShareCurrencyMeta {
  name: string;
  description: string;
  iconUrl?: string;
}

export interface RunOpts {
  readonly signer: Signer;
  readonly gasOwner?: SuiAddress;
  readonly sponsor?: Signer;
}

export function patchInitializer(template: PackageBytecode, initializerAddress: string): PackageBytecode {
  const moduleBytes = fromBase64(template.modules[0]!);

  const oldValue = new Uint8Array(33);
  oldValue[0] = 32;

  const newValue = new Uint8Array(33);
  newValue[0] = 32;
  newValue.set(fromHex(initializerAddress), 1);

  const patched = update_constants(moduleBytes, newValue, oldValue, "Vector(U8)");
  return { ...template, modules: [toBase64(patched)] };
}

export interface CreateShareCurrencyParams {
  template?: PackageBytecode;
  name: string;
  description: string;
  iconUrl?: string;
  initializerAddress?: string;
  treasuryCapRecipient?: string;
}

export const createShareCurrency = Effect.fn("createShareCurrency")(function* (
  params: CreateShareCurrencyParams,
  opts: RunOpts,
): Effect.fn.Return<ShareCurrency, RunError | UnexpectedEffects, Sui> {
  const signerAddress = opts.signer.address;
  const initializer = params.initializerAddress ?? signerAddress;
  const recipient = params.treasuryCapRecipient ?? signerAddress;

  const patched = patchInitializer(params.template ?? SHARE_TEMPLATE, initializer);
  const published = yield* Tx.run(publishShareCurrency(patched), opts);
  const packagesPublished = published.packagesPublished();
  const packageId = String(packagesPublished[0]?.id ?? "");
  if (packageId === "") {
    return yield* Effect.fail(
      new UnexpectedEffects({
        digest: published.digest,
        expected: "a published share package",
        found: packagesPublished.map((ref) => ref.id),
      }),
    );
  }

  const initialized = yield* Tx.run(
    initializeShareCurrency({
      shareCurrencyPackageId: packageId,
      name: params.name,
      description: params.description,
      iconUrl: params.iconUrl ?? "",
      treasuryCapRecipient: recipient,
    }),
    opts,
  );
  const currency = yield* initialized.expectCreated(CURRENCY_TYPE);
  const treasuryCap = yield* initialized.expectCreated(TREASURY_CAP_TYPE);

  return {
    packageId,
    currencyId: String(currency.id),
    shareType: `${packageId}::share::Share`,
    treasuryCapId: String(treasuryCap.id),
    gasUsed: published.gasUsedTotal + initialized.gasUsedTotal,
  };
});

function chunk<T>(items: readonly T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

export const publishShareCurrencies = Effect.fn("publishShareCurrencies")(function* (
  count: number,
  opts: RunOpts & { readonly initializerAddress?: string; readonly template?: PackageBytecode },
): Effect.fn.Return<{ packageIds: string[]; gasUsed: bigint }, RunError | UnexpectedEffects, Sui> {
  if (count <= 0) return { packageIds: [], gasUsed: 0n };

  const initializer = opts.initializerAddress ?? opts.signer.address;
  const patched = patchInitializer(opts.template ?? SHARE_TEMPLATE, initializer);

  const batchSizes: number[] = [];
  for (let remaining = count; remaining > 0; remaining -= PUBLISHES_PER_PTB) {
    batchSizes.push(Math.min(PUBLISHES_PER_PTB, remaining));
  }

  const results = yield* Effect.forEach(
    batchSizes,
    (n) =>
      Tx.run(
        (tx) => {
          for (let i = 0; i < n; i++) publishShareCurrency(patched)(tx);
        },
        { signer: opts.signer, gasOwner: opts.gasOwner, sponsor: opts.sponsor },
      ),
    { concurrency: "unbounded" },
  );

  const packageIds = results.flatMap((executed) => executed.packagesPublished().map((ref) => String(ref.id)));
  const gasUsed = results.reduce((sum, r) => sum + r.gasUsedTotal, 0n);
  if (packageIds.length !== count) {
    const lastResult = results[results.length - 1]!;
    return yield* Effect.fail(
      new UnexpectedEffects({
        digest: lastResult.digest,
        expected: `${count} published share packages`,
        found: packageIds.map((id) => ObjectId.make(id)),
      }),
    );
  }
  return { packageIds, gasUsed };
});

function currenciesFromResult(executed: Executed, batchPkgs: readonly string[]): Effect.Effect<ShareCurrency[], UnexpectedEffects> {
  return Effect.forEach(batchPkgs, (pkg) =>
    Effect.gen(function* () {
      const shareType = `${pkg}::share::Share`;
      const currency = yield* executed.expectCreated(`${CURRENCY_TYPE}<${shareType}>`);
      const treasury = yield* executed.expectCreated(`${TREASURY_CAP_TYPE}<${shareType}>`);
      return { packageId: pkg, currencyId: String(currency.id), shareType, treasuryCapId: String(treasury.id), gasUsed: 0n };
    }),
  );
}

export function initializeShareCurrencies<E = never>(
  packageIds: readonly string[],
  metaOf: (packageId: string) => ShareCurrencyMeta,
  opts: RunOpts & {
    readonly onBatch?: (currencies: ShareCurrency[], gasUsed: bigint) => Effect.Effect<void, E>;
  },
): Effect.Effect<{ currencies: ShareCurrency[]; gasUsed: bigint }, RunError | UnexpectedEffects | E, Sui> {
  return Effect.gen(function* () {
    if (packageIds.length === 0) return { currencies: [], gasUsed: 0n };

    const batches = chunk(packageIds, INITS_PER_PTB);
    const outcomes = yield* Effect.forEach(
      batches,
      (batchPkgs) =>
        Tx.run(
          (tx) => {
            for (const pkg of batchPkgs) {
              const meta = metaOf(pkg);
              initializeShareCurrency({
                shareCurrencyPackageId: pkg,
                name: meta.name,
                description: meta.description,
                iconUrl: meta.iconUrl ?? "",
                treasuryCapRecipient: opts.signer.address,
              })(tx);
            }
          },
          { signer: opts.signer, gasOwner: opts.gasOwner, sponsor: opts.sponsor },
        ).pipe(
          Effect.flatMap((executed) =>
            Effect.map(currenciesFromResult(executed, batchPkgs), (batchCurrencies) => ({
              batchCurrencies,
              gasUsed: executed.gasUsedTotal,
            })),
          ),
          Effect.flatMap(({ batchCurrencies, gasUsed }) =>
            (opts.onBatch ? opts.onBatch(batchCurrencies, gasUsed) : Effect.void).pipe(
              Effect.as({ batchCurrencies, gasUsed }),
            ),
          ),
          Effect.result,
        ),
      { concurrency: "unbounded" },
    );

    const currencies: ShareCurrency[] = [];
    let gasUsed = 0n;
    let firstFailure: RunError | UnexpectedEffects | E | undefined;
    for (const outcome of outcomes) {
      if (outcome._tag === "Success") {
        currencies.push(...outcome.success.batchCurrencies);
        gasUsed += outcome.success.gasUsed;
      } else if (firstFailure === undefined) {
        firstFailure = outcome.failure;
      }
    }
    if (firstFailure !== undefined) return yield* Effect.fail(firstFailure);
    return { currencies, gasUsed };
  });
}

import { Config, Context, Effect, Layer, Option, Result, Schema, Stream } from "effect";
import { normalizeStructTag } from "@mysten/sui/utils";
import {
  ObjectId,
  Sui,
  SuiSchema,
  TransportError,
  type DecodeError,
  type Recipe,
  type SuiService,
} from "@unconfirmed/sui-effect";
import * as party from "./contracts/partyos/party.ts";
import {
  getPartyDeployment,
  normalizePartyDeployment,
  validatePartyDeployment,
  type PartyDeployment,
} from "./deployments.ts";
import { PartyNotFound, PartyosDeploymentError, type PartyBatchItemError, type PartyReadError } from "./errors.ts";
import { partyContent } from "./schema.ts";
import {
  acceptInvite,
  createGroupParty,
  createIndividualParty,
  declineInvite,
  inviteParty,
  leaveGroup,
  removeMember,
  revokeInvite,
  setName,
  type AcceptInviteParams,
  type CreatePartyParams,
  type DeclineInviteParams,
  type InvitePartyParams,
  type LeaveGroupParams,
  type RemoveMemberParams,
  type RevokeInviteParams,
  type SetNameParams,
} from "./transactions.ts";
import type { Party } from "./types.ts";

export interface BoundBuilders {
  readonly createIndividualParty: (p: Omit<CreatePartyParams, "partyPackageId">) => Recipe;
  readonly createGroupParty: (p: Omit<CreatePartyParams, "partyPackageId">) => Recipe;
  readonly setName: (p: Omit<SetNameParams, "partyPackageId">) => Recipe;
  readonly inviteParty: (p: Omit<InvitePartyParams, "partyPackageId">) => Recipe;
  readonly acceptInvite: (p: Omit<AcceptInviteParams, "partyPackageId">) => Recipe;
  readonly declineInvite: (p: Omit<DeclineInviteParams, "partyPackageId">) => Recipe;
  readonly revokeInvite: (p: Omit<RevokeInviteParams, "partyPackageId">) => Recipe;
  readonly leaveGroup: (p: Omit<LeaveGroupParams, "partyPackageId">) => Recipe;
  readonly removeMember: (p: Omit<RemoveMemberParams, "partyPackageId">) => Recipe;
}

export interface PartyosService {
  readonly deployment: PartyDeployment;
  readonly getPartyById: (partyId: ObjectId) => Effect.Effect<Party, PartyReadError>;
  readonly getPartiesByIds: (
    partyIds: ReadonlyArray<ObjectId>,
  ) => Effect.Effect<ReadonlyArray<Result.Result<Party, PartyBatchItemError>>, TransportError>;
  readonly getMemberships: (
    partyId: ObjectId,
  ) => Effect.Effect<ReadonlyArray<ObjectId>, DecodeError | TransportError>;
  readonly getPendingInvites: (
    groupId: ObjectId,
  ) => Effect.Effect<ReadonlyArray<ObjectId>, DecodeError | TransportError>;
  readonly getPendingMemberships: (
    partyId: ObjectId,
  ) => Effect.Effect<ReadonlyArray<ObjectId>, DecodeError | TransportError>;
  readonly isMember: (memberId: ObjectId, groupId: ObjectId) => Effect.Effect<boolean, TransportError>;
  readonly tx: BoundBuilders;
}

export const PARTYOS_TEST_DEPLOYMENT: PartyDeployment = normalizePartyDeployment({
  partyos: `0x${"0".repeat(63)}2`,
});

const safeNormalizeStructTag = Option.liftThrowable(normalizeStructTag);

function collectKeyIds(
  sui: SuiService,
  parent: ObjectId,
  tag: string,
  codec: Schema.Codec<readonly [string], Uint8Array>,
): Effect.Effect<ReadonlyArray<ObjectId>, DecodeError | TransportError> {
  return sui.streamDynamicFields(parent).pipe(
    Stream.filter((entry) => Option.contains(safeNormalizeStructTag(entry.name.type), tag)),
    Stream.mapEffect((entry) => SuiSchema.decode(codec, entry.name.bcs, { actualType: entry.name.type })),
    Stream.map(([id]) => ObjectId.make(id)),
    Stream.runCollect,
    Effect.map((chunk) => Array.from(chunk)),
  );
}

const make = (deployment: PartyDeployment): Effect.Effect<PartyosService, never, Sui> =>
  Effect.gen(function* () {
    const sui = yield* Sui;
    const packageId = deployment.partyos;
    const typeOrigin = deployment.typeOrigin ?? packageId;
    const content = partyContent(typeOrigin);
    const membershipKeyTag = normalizeStructTag(`${typeOrigin}::party::MembershipKey`);
    const pendingInviteKeyTag = normalizeStructTag(`${typeOrigin}::party::PendingInviteKey`);
    const pendingMembershipKeyTag = normalizeStructTag(`${typeOrigin}::party::PendingMembershipKey`);
    const membershipKeyCodec = SuiSchema.bcs(party.MembershipKey, membershipKeyTag);
    const pendingInviteKeyCodec = SuiSchema.bcs(party.PendingInviteKey, pendingInviteKeyTag);
    const pendingMembershipKeyCodec = SuiSchema.bcs(party.PendingMembershipKey, pendingMembershipKeyTag);

    const getPartyById = Effect.fn("Partyos.getPartyById")(function* (partyId: ObjectId) {
      return yield* sui.getObject(partyId, { schema: content }).pipe(
        Effect.map((object) => object.content),
        Effect.catchTag(["ObjectNotFound", "ObjectDeleted"], () => Effect.fail(new PartyNotFound({ partyId }))),
        Effect.catchTag("ObjectUnavailable", (error) =>
          Effect.fail(new TransportError({ method: "Partyos.getPartyById", retryable: false, cause: error })),
        ),
      );
    }, Effect.provideService(Sui, sui));

    const getPartiesByIds = Effect.fn("Partyos.getPartiesByIds")(function* (partyIds: ReadonlyArray<ObjectId>) {
      const distinct = [...new Set(partyIds)];
      const results = yield* sui.getObjects(distinct, { schema: content });
      return results.map((result) =>
        Result.mapBoth(result, {
          onSuccess: (object) => object.content,
          onFailure: (error): PartyBatchItemError =>
            error._tag === "ObjectNotFound" || error._tag === "ObjectDeleted"
              ? new PartyNotFound({ partyId: error.objectId })
              : error,
        }),
      );
    }, Effect.provideService(Sui, sui));

    const getMemberships = Effect.fn("Partyos.getMemberships")(function* (partyId: ObjectId) {
      return yield* collectKeyIds(sui, partyId, membershipKeyTag, membershipKeyCodec);
    }, Effect.provideService(Sui, sui));

    const getPendingInvites = Effect.fn("Partyos.getPendingInvites")(function* (groupId: ObjectId) {
      return yield* collectKeyIds(sui, groupId, pendingInviteKeyTag, pendingInviteKeyCodec);
    }, Effect.provideService(Sui, sui));

    const getPendingMemberships = Effect.fn("Partyos.getPendingMemberships")(function* (partyId: ObjectId) {
      return yield* collectKeyIds(sui, partyId, pendingMembershipKeyTag, pendingMembershipKeyCodec);
    }, Effect.provideService(Sui, sui));

    const isMember = Effect.fn("Partyos.isMember")(function* (memberId: ObjectId, groupId: ObjectId) {
      const field = yield* sui.getDynamicFieldOption(memberId, {
        type: membershipKeyTag,
        bcs: party.MembershipKey.serialize([groupId]).toBytes(),
      });
      return Option.isSome(field);
    }, Effect.provideService(Sui, sui));

    const tx: BoundBuilders = {
      createIndividualParty: (p) => createIndividualParty({ ...p, partyPackageId: packageId }),
      createGroupParty: (p) => createGroupParty({ ...p, partyPackageId: packageId }),
      setName: (p) => setName({ ...p, partyPackageId: packageId }),
      inviteParty: (p) => inviteParty({ ...p, partyPackageId: packageId }),
      acceptInvite: (p) => acceptInvite({ ...p, partyPackageId: packageId }),
      declineInvite: (p) => declineInvite({ ...p, partyPackageId: packageId }),
      revokeInvite: (p) => revokeInvite({ ...p, partyPackageId: packageId }),
      leaveGroup: (p) => leaveGroup({ ...p, partyPackageId: packageId }),
      removeMember: (p) => removeMember({ ...p, partyPackageId: packageId }),
    };

    return {
      deployment,
      getPartyById,
      getPartiesByIds,
      getMemberships,
      getPendingInvites,
      getPendingMemberships,
      isMember,
      tx,
    };
  });

export class Partyos extends Context.Service<Partyos, PartyosService>()("@misofm/partyos/Partyos") {
  static readonly layer = (
    options: { readonly deployment?: PartyDeployment } = {},
  ): Layer.Layer<Partyos, PartyosDeploymentError, Sui> =>
    Layer.unwrap(
      Effect.gen(function* () {
        const deployment =
          options.deployment !== undefined
            ? yield* validatePartyDeployment(options.deployment)
            : yield* Effect.gen(function* () {
                const sui = yield* Sui;
                return yield* Effect.try({
                  try: () => getPartyDeployment(sui.network),
                  catch: (cause) =>
                    new PartyosDeploymentError({
                      message: cause instanceof Error ? cause.message : String(cause),
                    }),
                });
              });
        return Layer.effect(Partyos, make(deployment));
      }),
    );

  static readonly layerConfig: Layer.Layer<Partyos, Config.ConfigError | PartyosDeploymentError, Sui> =
    Layer.unwrap(
      Effect.gen(function* () {
        const packageId = yield* Config.NonEmptyString("PACKAGE_ID").pipe(Config.option, Config.nested("PARTYOS"));
        return Partyos.layer(Option.isSome(packageId) ? { deployment: { partyos: packageId.value } } : {});
      }),
    );

  static readonly layerTest = (
    deployment: PartyDeployment = PARTYOS_TEST_DEPLOYMENT,
  ): Layer.Layer<Partyos, never, Sui> => Layer.effect(Partyos, make(deployment));
}

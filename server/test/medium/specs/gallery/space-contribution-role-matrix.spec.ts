/**
Space contributors: ACTOR × SPACE SETTINGS × CREATOR STATUS × OPERATION matrix
(specs/2026-12-01-space-contributors-design.md, §2.2).

The access and RBAC oracles do not reach these gates (nothing is widened through `checkAccess`), so this file is
their RBAC guarantee (CLAUDE.md rule 7). Every combination is enumerated:
  actors     the creator (Owner), a co-owner, an editor, a viewer, a non-member, a non-member server admin
  settings   contributions off | uploads on | uploads and trash on | uploads, trash and trash of the custodian's photos
  creator    still an Owner | demoted to Editor (the co-owner stays Owner)
  operations getUploader (the upload gate), checkUpload, trash of: own upload, another member's upload, a space photo
             nobody contributed, an own upload that is also in an album, a photo another member owns; and the three
             settings through
             SharedSpaceService.update

Expectations come from `expectedOutcome`, a restatement of §2.2 that imports nothing from the service. After every
denied call the database is checked: no photo trashed, settings unchanged. The outcome grid is snapshotted.
Mutation-check: removing the role check, the `contributionsOwnedBySpace` check, the trash setting check, the
album/other-space rule in getTrashableContributions, the custodian check or the owner rule in getTrashableSpaceAssets
each fails this spec.
*/
import { BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';
import { Kysely } from 'kysely';
import { AssetStatus, SharedSpaceRole } from 'src/enum.js';
import { GallerySpaceContributionService } from 'src/gallery/services/space-contribution.service.js';
import { AccessRepository } from 'src/repositories/access.repository.js';
import { AlbumRepository } from 'src/repositories/album.repository.js';
import { AssetRepository } from 'src/repositories/asset.repository.js';
import { ConfigRepository } from 'src/repositories/config.repository.js';
import { DatabaseRepository } from 'src/repositories/database.repository.js';
import { EventRepository } from 'src/repositories/event.repository.js';
import { JobRepository } from 'src/repositories/job.repository.js';
import { LoggingRepository } from 'src/repositories/logging.repository.js';
import { SharedSpaceRepository } from 'src/repositories/shared-space.repository.js';
import { StorageRepository } from 'src/repositories/storage.repository.js';
import { SystemMetadataRepository } from 'src/repositories/system-metadata.repository.js';
import { UserRepository } from 'src/repositories/user.repository.js';
import { DB } from 'src/schema/index.js';
import { SharedSpaceService } from 'src/services/shared-space.service.js';
import { MediumTestContext, newMediumService } from 'test/medium.factory.js';
import { factory } from 'test/small.factory.js';
import { getKyselyDB } from 'test/utils.js';

let defaultDatabase: Kysely<DB>;

beforeAll(async () => {
  defaultDatabase = await getKyselyDB();
});

const ACTORS = ['creator', 'co-owner', 'editor', 'viewer', 'non-member', 'non-member-admin'] as const;
type Actor = (typeof ACTORS)[number];

const SETTINGS = ['off', 'upload', 'upload+trash', 'upload+trash+all'] as const;
type Setting = (typeof SETTINGS)[number];

type Op =
  | 'upload'
  | 'check'
  | 'trash-own'
  | 'trash-other'
  | 'trash-plain'
  | 'trash-own-in-album'
  | 'trash-foreign'
  | 'trashable-own'
  | 'set-contributionsOwnedBySpace'
  | 'set-contributorsCanTrashOwnUploads'
  | 'set-contributorsCanTrashSpaceAssets';
const OPS: Op[] = [
  'upload',
  'check',
  'trash-own',
  'trash-other',
  'trash-plain',
  'trash-own-in-album',
  'trash-foreign',
  'trashable-own',
  'set-contributionsOwnedBySpace',
  'set-contributorsCanTrashOwnUploads',
  'set-contributorsCanTrashSpaceAssets',
];

type Outcome = 'ok' | 'ok:0' | 'ok:1' | 400 | 403 | 409;

// ---------------------------------------------------------------------------------------------------------------
// Truth table (§2.2), restated
// ---------------------------------------------------------------------------------------------------------------

const roleOf = (actor: Actor, creatorIsOwner: boolean): SharedSpaceRole | undefined => {
  switch (actor) {
    case 'creator': {
      return creatorIsOwner ? SharedSpaceRole.Owner : SharedSpaceRole.Editor;
    }
    case 'co-owner': {
      return SharedSpaceRole.Owner;
    }
    case 'editor': {
      return SharedSpaceRole.Editor;
    }
    case 'viewer': {
      return SharedSpaceRole.Viewer;
    }
    default: {
      return undefined;
    }
  }
};

const expectedOutcome = (actor: Actor, setting: Setting, creatorIsOwner: boolean, op: Op): Outcome => {
  const role = roleOf(actor, creatorIsOwner);
  if (op.startsWith('set-')) {
    return role === SharedSpaceRole.Owner ? 'ok' : 403;
  }
  const contributor = role === SharedSpaceRole.Owner || role === SharedSpaceRole.Editor;
  if (!contributor || setting === 'off') {
    return 403;
  }
  if (op === 'upload' || op === 'check') {
    return creatorIsOwner ? 'ok' : 409;
  }
  if (setting === 'upload+trash+all') {
    // Any of the custodian's own photos in the space, albums and other spaces included, while there is a custodian.
    if (!creatorIsOwner) {
      return 409;
    }
    if (op === 'trashable-own') {
      return 'ok:1';
    }
    return op === 'trash-foreign' ? 400 : 'ok';
  }
  if (op === 'trashable-own') {
    return setting === 'upload+trash' ? 'ok:1' : 'ok:0';
  }
  if (setting !== 'upload+trash') {
    return 403;
  }
  return op === 'trash-own' ? 'ok' : 400;
};

// ---------------------------------------------------------------------------------------------------------------
// World
// ---------------------------------------------------------------------------------------------------------------

const setup = () => {
  const { sut, ctx } = newMediumService(GallerySpaceContributionService, {
    database: defaultDatabase,
    real: [
      AccessRepository,
      AlbumRepository,
      AssetRepository,
      ConfigRepository,
      DatabaseRepository,
      SharedSpaceRepository,
      SystemMetadataRepository,
      UserRepository,
    ],
    mock: [EventRepository, LoggingRepository, JobRepository, StorageRepository],
  });
  ctx.getMock(JobRepository).queue.mockResolvedValue(void 0);
  ctx.getMock(JobRepository).queueAll.mockResolvedValue(void 0);
  ctx.getMock(EventRepository).emit.mockResolvedValue(void 0);
  return { sut, spaces: ctx.getService(SharedSpaceService), ctx };
};

type User = { id: string; email: string; isAdmin: boolean };

const buildWorld = async (ctx: MediumTestContext, setting: Setting, creatorIsOwner: boolean) => {
  const users = {} as Record<Actor | 'other-editor', User>;
  for (const fixture of [...ACTORS, 'other-editor'] as const) {
    const { user } = await ctx.newUser({ isAdmin: fixture === 'non-member-admin' });
    users[fixture] = { id: user.id, email: user.email, isAdmin: user.isAdmin };
  }

  const { space } = await ctx.newSharedSpace({
    createdById: users.creator.id,
    faceRecognitionEnabled: false,
    contributionsOwnedBySpace: setting !== 'off',
    contributorsCanTrashOwnUploads: setting.startsWith('upload+trash'),
    contributorsCanTrashSpaceAssets: setting === 'upload+trash+all',
  });
  const members: Array<[Actor | 'other-editor', SharedSpaceRole]> = [
    ['creator', creatorIsOwner ? SharedSpaceRole.Owner : SharedSpaceRole.Editor],
    ['co-owner', SharedSpaceRole.Owner],
    ['editor', SharedSpaceRole.Editor],
    ['viewer', SharedSpaceRole.Viewer],
    ['other-editor', SharedSpaceRole.Editor],
  ];
  for (const [fixture, role] of members) {
    await ctx.newSharedSpaceMember({ spaceId: space.id, userId: users[fixture].id, role });
  }

  const { result: album } = await ctx.newAlbum({ ownerId: users.creator.id, albumName: 'custodian album' });

  // Every photo belongs to the creator, as a contribution would. Non-members get an "own upload" too: a member who
  // uploaded and was then removed must lose the grant.
  const contributed = async (uploader: User | null, inAlbum = false) => {
    const { asset } = await ctx.newAsset({ ownerId: users.creator.id });
    await ctx.newSharedSpaceAsset({
      spaceId: space.id,
      assetId: asset.id,
      addedById: uploader?.id ?? users.creator.id,
    });
    if (uploader) {
      await ctx.database
        .insertInto('shared_space_contribution')
        .values({ spaceId: space.id, assetId: asset.id, uploadedById: uploader.id })
        .execute();
    }
    if (inAlbum) {
      await ctx.newAlbumAsset({ albumId: album.id, assetId: asset.id });
    }
    return asset.id;
  };

  const own = {} as Record<Actor, { plain: string; inAlbum: string }>;
  for (const actor of ACTORS) {
    own[actor] = { plain: await contributed(users[actor]), inAlbum: await contributed(users[actor], true) };
  }
  const other = await contributed(users['other-editor']);
  const plain = await contributed(null);
  // A photo in the space that another member owns: never the custodian's to trash.
  const { asset: foreignAsset } = await ctx.newAsset({ ownerId: users['other-editor'].id });
  await ctx.newSharedSpaceAsset({ spaceId: space.id, assetId: foreignAsset.id, addedById: users['other-editor'].id });
  const foreign = foreignAsset.id;

  return { users, space, own, other, plain, foreign };
};

const authOf = (user: User) => factory.auth({ user: { id: user.id, email: user.email, isAdmin: user.isAdmin } });

const outcomeOf = (error: unknown): Outcome => {
  if (error instanceof ForbiddenException) {
    return 403;
  }
  if (error instanceof BadRequestException) {
    return 400;
  }
  if (error instanceof ConflictException) {
    return 409;
  }
  throw error;
};

const stateOf = async (db: Kysely<DB>, spaceId: string) => {
  const trashed = await db
    .selectFrom('asset')
    .innerJoin('shared_space_asset', 'shared_space_asset.assetId', 'asset.id')
    .select('asset.id')
    .where('shared_space_asset.spaceId', '=', spaceId)
    .where('asset.deletedAt', 'is not', null)
    .execute();
  const space = await db
    .selectFrom('shared_space')
    .select(['contributionsOwnedBySpace', 'contributorsCanTrashOwnUploads', 'contributorsCanTrashSpaceAssets'])
    .where('id', '=', spaceId)
    .executeTakeFirstOrThrow();
  return { trashed: trashed.map(({ id }) => id).toSorted(), ...space };
};

// ---------------------------------------------------------------------------------------------------------------
// Spec
// ---------------------------------------------------------------------------------------------------------------

describe('space contribution role matrix', () => {
  test('actor list covers every SharedSpaceRole', () => {
    const covered = new Set(ACTORS.map((actor) => roleOf(actor, true)));
    for (const role of Object.values(SharedSpaceRole)) {
      expect(covered.has(role), `no actor holds role ${role}`).toBe(true);
    }
  });

  test('every actor × setting × creator status × operation matches the truth table', { timeout: 600_000 }, async () => {
    const { sut, spaces, ctx } = setup();
    const db = ctx.database;
    const grid: Record<string, string> = {};
    const mismatches: string[] = [];

    for (const setting of SETTINGS) {
      for (const creatorIsOwner of [true, false]) {
        const world = await buildWorld(ctx, setting, creatorIsOwner);
        const baseline = await stateOf(db, world.space.id);

        for (const actor of ACTORS) {
          const auth = authOf(world.users[actor]);
          for (const op of OPS) {
            const key = `${setting}|creator=${creatorIsOwner ? 'owner' : 'demoted'}|${actor}|${op}`;
            const trashTarget = {
              'trash-own': world.own[actor].plain,
              'trash-other': world.other,
              'trash-plain': world.plain,
              'trash-own-in-album': world.own[actor].inAlbum,
              'trash-foreign': world.foreign,
            }[op as string];

            let outcome: Outcome;
            let trashableCount: number | undefined;
            try {
              switch (op) {
                case 'upload': {
                  const uploader = await sut.getUploader(auth, world.space.id);
                  expect(uploader.user.id, key).toBe(world.users.creator.id);
                  expect(uploader.user.isAdmin, key).toBe(false);
                  break;
                }
                case 'check': {
                  await sut.checkUpload(auth, world.space.id, { assets: [] });
                  break;
                }
                case 'trashable-own': {
                  const { ids } = await sut.getTrashable(auth, world.space.id, { ids: [world.own[actor].plain] });
                  trashableCount = ids.length;
                  break;
                }
                case 'set-contributionsOwnedBySpace':
                case 'set-contributorsCanTrashOwnUploads':
                case 'set-contributorsCanTrashSpaceAssets': {
                  const field = op.slice(4) as
                    | 'contributionsOwnedBySpace'
                    | 'contributorsCanTrashOwnUploads'
                    | 'contributorsCanTrashSpaceAssets';
                  const result = await spaces.update(auth, world.space.id, { [field]: !baseline[field] });
                  expect(result[field], key).toBe(!baseline[field]);
                  break;
                }
                default: {
                  await sut.trashOwnUploads(auth, world.space.id, { ids: [trashTarget!] });
                }
              }
              outcome = trashableCount === undefined ? 'ok' : (`ok:${trashableCount}` as Outcome);
            } catch (error) {
              outcome = outcomeOf(error);
            }

            grid[key] = String(outcome);
            const expected = expectedOutcome(actor, setting, creatorIsOwner, op);
            if (outcome !== expected) {
              mismatches.push(`${key}: expected ${expected}, got ${outcome}`);
            }

            const after = await stateOf(db, world.space.id);
            if (outcome === 'ok' && trashTarget) {
              expect(after.trashed, key).toEqual([trashTarget]);
            } else if ((outcome === 'ok' && op.startsWith('set-')) || op === 'trashable-own') {
              expect(after.trashed, key).toEqual([]);
            } else {
              expect(after, `${key}: a refused call wrote`).toEqual(baseline);
            }

            // Back to the baseline for the next case.
            await db
              .updateTable('asset')
              .set({ deletedAt: null, status: AssetStatus.Active })
              .where('ownerId', 'in', [world.users.creator.id, world.users['other-editor'].id])
              .execute();
            await db
              .updateTable('shared_space')
              .set({
                contributionsOwnedBySpace: baseline.contributionsOwnedBySpace,
                contributorsCanTrashOwnUploads: baseline.contributorsCanTrashOwnUploads,
                contributorsCanTrashSpaceAssets: baseline.contributorsCanTrashSpaceAssets,
              })
              .where('id', '=', world.space.id)
              .execute();
          }
        }
      }
    }

    expect(mismatches).toEqual([]);
    expect(grid).toMatchSnapshot();
  });
});

/**
Space-only accounts (specs/2026-12-01-space-contributors-design.md §6): ACTOR × OPERATION.

  actors     an ordinary user, a space-only user (an Editor of a space that takes contributions), a server admin
  operations AssetUpload into their own library (checkAccess, the gate upstream's upload calls), upload into the space
             (the contributor gate), and an admin marking each of them space-only

Mutation-check: dropping the isSpaceOnly narrowing in checkAccess's AssetUpload case fails the first row.
*/
import { BadRequestException } from '@nestjs/common';
import { Kysely } from 'kysely';
import { Permission, SharedSpaceRole } from 'src/enum.js';
import { GallerySpaceContributionService } from 'src/gallery/services/space-contribution.service.js';
import { GallerySpaceOnlyService } from 'src/gallery/services/space-only.service.js';
import { AccessRepository } from 'src/repositories/access.repository.js';
import { EventRepository } from 'src/repositories/event.repository.js';
import { JobRepository } from 'src/repositories/job.repository.js';
import { LoggingRepository } from 'src/repositories/logging.repository.js';
import { SharedSpaceRepository } from 'src/repositories/shared-space.repository.js';
import { StorageRepository } from 'src/repositories/storage.repository.js';
import { UserRepository } from 'src/repositories/user.repository.js';
import { DB } from 'src/schema/index.js';
import { checkAccess } from 'src/utils/access.js';
import { newMediumService } from 'test/medium.factory.js';
import { factory } from 'test/small.factory.js';
import { getKyselyDB } from 'test/utils.js';

let defaultDatabase: Kysely<DB>;

beforeAll(async () => {
  defaultDatabase = await getKyselyDB();
});

const setup = () => {
  const { sut, ctx } = newMediumService(GallerySpaceOnlyService, {
    database: defaultDatabase,
    real: [AccessRepository, SharedSpaceRepository, UserRepository],
    mock: [EventRepository, LoggingRepository, JobRepository, StorageRepository],
  });
  return { sut, contributions: ctx.getService(GallerySpaceContributionService), ctx };
};

describe('space-only accounts', () => {
  test('a space-only account uploads only into spaces', async () => {
    const { sut, contributions, ctx } = setup();
    const access = ctx.get(AccessRepository);
    const { user: owner } = await ctx.newUser();
    const { user: ordinary } = await ctx.newUser();
    const { user: photographer } = await ctx.newUser();
    const { user: admin } = await ctx.newUser({ isAdmin: true });

    const { space } = await ctx.newSharedSpace({ createdById: owner.id, contributionsOwnedBySpace: true });
    await ctx.newSharedSpaceMember({ spaceId: space.id, userId: owner.id, role: SharedSpaceRole.Owner });
    await ctx.newSharedSpaceMember({ spaceId: space.id, userId: photographer.id, role: SharedSpaceRole.Editor });

    await sut.set(photographer.id, { spaceOnly: true });
    await expect(sut.set(admin.id, { spaceOnly: true })).rejects.toBeInstanceOf(BadRequestException);

    const canUploadOwn = async (user: { id: string; email: string; isAdmin: boolean }) => {
      const auth = factory.auth({ user: { id: user.id, email: user.email, isAdmin: user.isAdmin } });
      const granted = await checkAccess(access, { auth, permission: Permission.AssetUpload, ids: [user.id] });
      return granted.has(user.id);
    };

    expect({
      ordinary: await canUploadOwn(ordinary),
      photographer: await canUploadOwn(photographer),
      admin: await canUploadOwn(admin),
    }).toEqual({ ordinary: true, photographer: false, admin: true });

    // Into the space they act as the custodian, whose own upload access is unaffected.
    const uploader = await contributions.getUploader(
      factory.auth({ user: { id: photographer.id, email: photographer.email } }),
      space.id,
    );
    expect(uploader.user.id).toBe(owner.id);
    expect(await canUploadOwn({ ...owner, isAdmin: false })).toBe(true);

    expect(await sut.getMine(factory.auth({ user: { id: photographer.id } }))).toEqual({ spaceOnly: true });

    await sut.set(photographer.id, { spaceOnly: false });
    expect(await canUploadOwn(photographer)).toBe(true);
  });
});

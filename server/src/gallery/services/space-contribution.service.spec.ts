import { BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';
import { AssetMediaStatus, AssetUploadAction } from 'src/dtos/asset-media-response.dto.js';
import { AssetMediaCreateDto } from 'src/dtos/asset-media.dto.js';
import { AssetStatus, AssetVisibility, JobName, SharedSpaceRole, SpaceCreatorPhotoAction } from 'src/enum.js';
import { GallerySpaceContributionService } from 'src/gallery/services/space-contribution.service.js';
import type { UploadFile } from 'src/types.js';
import { factory, newUuid } from 'test/small.factory.js';
import { ServiceMocks, newTestService } from 'test/utils.js';

// Behaviour around the gates: what is written, what is withheld. Who may call what is the medium matrix
// (test/medium/specs/gallery/space-contribution-role-matrix.spec.ts).
describe(GallerySpaceContributionService.name, () => {
  let sut: GallerySpaceContributionService;
  let mocks: ServiceMocks;

  const creator = factory.user();
  const editor = factory.user();
  const actor = factory.auth({ user: { id: editor.id } });
  const uploader = factory.auth({ user: { id: creator.id } });
  const file = { originalPath: '/upload/a.jpg', size: 10 } as UploadFile;
  const dto = { fileCreatedAt: new Date(), fileModifiedAt: new Date(), isFavorite: true } as AssetMediaCreateDto;

  const space = () =>
    factory.sharedSpace({
      createdById: creator.id,
      contributionsOwnedBySpace: true,
      contributorsCanTrashOwnUploads: true,
      faceRecognitionEnabled: false,
    });

  const membership = (roles: Record<string, SharedSpaceRole>) =>
    mocks.sharedSpace.getMember.mockImplementation((spaceId: string, userId: string) =>
      Promise.resolve(
        roles[userId]
          ? ({ ...factory.sharedSpaceMember({ spaceId, userId, role: roles[userId] }) } as never)
          : undefined,
      ),
    );

  beforeEach(() => {
    ({ sut, mocks } = newTestService(GallerySpaceContributionService));
    mocks.job.queue.mockResolvedValue();
    mocks.sharedSpace.logActivity.mockResolvedValue();
    mocks.sharedSpace.addContribution.mockResolvedValue();
  });

  describe('getUploader', () => {
    it('acts as the creator, without admin rights or a session', async () => {
      const s = space();
      mocks.sharedSpace.getById.mockResolvedValue(s);
      membership({ [editor.id]: SharedSpaceRole.Editor, [creator.id]: SharedSpaceRole.Owner });
      mocks.user.get.mockResolvedValue({ ...factory.userAdmin({ id: creator.id }), isAdmin: true } as never);

      const result = await sut.getUploader(actor, s.id);

      expect(result.user.id).toBe(creator.id);
      expect(result.user.isAdmin).toBe(false);
      expect(result.session).toBeUndefined();
      expect(result.apiKey).toBeUndefined();
      expect(result.sharedLink).toBeUndefined();
    });

    it('refuses with 409 when the creator is no longer an owner', async () => {
      const s = space();
      mocks.sharedSpace.getById.mockResolvedValue(s);
      membership({ [editor.id]: SharedSpaceRole.Editor, [creator.id]: SharedSpaceRole.Editor });

      await expect(sut.getUploader(actor, s.id)).rejects.toBeInstanceOf(ConflictException);
      expect(mocks.user.get).not.toHaveBeenCalled();
    });

    it('refuses a shared link before reading the space', async () => {
      const auth = factory.auth({ user: { id: editor.id }, sharedLink: {} });

      await expect(sut.getUploader(auth, newUuid())).rejects.toBeInstanceOf(ForbiddenException);
      expect(mocks.sharedSpace.getById).not.toHaveBeenCalled();
    });
  });

  describe('uploadToSpace', () => {
    it('uploads as the uploader, never as a favorite, and records the actor as the uploader', async () => {
      const spaceId = newUuid();
      const assetId = newUuid();
      const upload = vi.spyOn(sut, 'uploadAsset').mockResolvedValue({ status: AssetMediaStatus.CREATED, id: assetId });
      mocks.sharedSpace.update.mockResolvedValue(space());
      mocks.sharedSpace.getById.mockResolvedValue(space());

      const result = await sut.uploadToSpace(actor, uploader, spaceId, dto, file);

      expect(result).toEqual({ status: AssetMediaStatus.CREATED, id: assetId });
      expect(upload).toHaveBeenCalledWith(uploader, { ...dto, isFavorite: false }, file, undefined);
      expect(mocks.sharedSpace.addContribution).toHaveBeenCalledWith({
        spaceId,
        assetId,
        uploadedById: editor.id,
        link: true,
      });
    });

    it('records but does not link the hidden motion part of a live photo', async () => {
      const assetId = newUuid();
      vi.spyOn(sut, 'uploadAsset').mockResolvedValue({ status: AssetMediaStatus.CREATED, id: assetId });

      await sut.uploadToSpace(actor, uploader, newUuid(), { ...dto, visibility: AssetVisibility.Hidden }, file);

      expect(mocks.sharedSpace.addContribution).toHaveBeenCalledWith(expect.objectContaining({ link: false }));
      expect(mocks.sharedSpace.logActivity).not.toHaveBeenCalled();
    });

    it.each([AssetVisibility.Archive, AssetVisibility.Locked])(
      'refuses visibility %s and deletes the uploaded file',
      async (visibility) => {
        const upload = vi.spyOn(sut, 'uploadAsset');

        await expect(
          sut.uploadToSpace(actor, uploader, newUuid(), { ...dto, visibility }, file),
        ).rejects.toBeInstanceOf(BadRequestException);
        expect(upload).not.toHaveBeenCalled();
        expect(mocks.job.queue).toHaveBeenCalledWith({
          name: JobName.FileDelete,
          data: { files: [file.originalPath, undefined] },
        });
      },
    );

    it('refuses a live photo video that is not the actor own upload into the space', async () => {
      const upload = vi.spyOn(sut, 'uploadAsset');
      mocks.sharedSpace.isContribution.mockResolvedValue(false);

      await expect(
        sut.uploadToSpace(actor, uploader, newUuid(), { ...dto, livePhotoVideoId: newUuid() }, file),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(upload).not.toHaveBeenCalled();
      expect(mocks.job.queue).toHaveBeenCalledWith(expect.objectContaining({ name: JobName.FileDelete }));
    });

    it('withholds the id of a duplicate outside the space and links nothing', async () => {
      vi.spyOn(sut, 'uploadAsset').mockResolvedValue({ status: AssetMediaStatus.DUPLICATE, id: newUuid() });
      mocks.sharedSpace.isAssetInSpace.mockResolvedValue(false);

      const result = await sut.uploadToSpace(actor, uploader, newUuid(), dto, file);

      expect(result).toEqual({ status: AssetMediaStatus.DUPLICATE });
      expect(mocks.sharedSpace.addContribution).not.toHaveBeenCalled();
    });

    it('returns the id of a duplicate already in the space', async () => {
      const id = newUuid();
      vi.spyOn(sut, 'uploadAsset').mockResolvedValue({ status: AssetMediaStatus.DUPLICATE, id });
      mocks.sharedSpace.isAssetInSpace.mockResolvedValue(true);

      await expect(sut.uploadToSpace(actor, uploader, newUuid(), dto, file)).resolves.toEqual({
        status: AssetMediaStatus.DUPLICATE,
        id,
      });
    });
  });

  describe('checkUpload', () => {
    it('reports only duplicates already in the space', async () => {
      const s = space();
      const inSpace = newUuid();
      mocks.sharedSpace.getById.mockResolvedValue(s);
      membership({ [editor.id]: SharedSpaceRole.Editor, [creator.id]: SharedSpaceRole.Owner });
      mocks.user.get.mockResolvedValue(factory.userAdmin({ id: creator.id }) as never);
      mocks.sharedSpace.getSpaceDuplicatesByChecksums.mockResolvedValue([
        { id: inSpace, checksum: Buffer.from('a'.repeat(40), 'hex') },
      ] as never);

      const { results } = await sut.checkUpload(actor, s.id, {
        assets: [
          { id: 'a', checksum: 'a'.repeat(40) },
          { id: 'b', checksum: 'b'.repeat(40) },
        ],
      });

      expect(mocks.sharedSpace.getSpaceDuplicatesByChecksums).toHaveBeenCalledWith(s.id, creator.id, expect.any(Array));
      expect(results).toEqual([
        expect.objectContaining({ id: 'a', action: AssetUploadAction.REJECT, assetId: inSpace }),
        { id: 'b', action: AssetUploadAction.ACCEPT },
      ]);
    });
  });

  describe('trashOwnUploads', () => {
    it('trashes as the custodian and logs the actor', async () => {
      const s = space();
      const ids = [newUuid(), newUuid()];
      mocks.sharedSpace.getById.mockResolvedValue(s);
      membership({ [editor.id]: SharedSpaceRole.Editor });
      mocks.sharedSpace.getTrashableContributions.mockResolvedValue(ids);
      mocks.asset.updateAll.mockResolvedValue();

      await sut.trashOwnUploads(actor, s.id, { ids: [...ids, ids[0]] });

      expect(mocks.sharedSpace.getTrashableContributions).toHaveBeenCalledWith(s.id, editor.id, creator.id, ids);
      expect(mocks.asset.updateAll).toHaveBeenCalledWith(ids, {
        deletedAt: expect.any(Date),
        status: AssetStatus.Trashed,
      });
      expect(mocks.event.emit).toHaveBeenCalledWith('AssetTrashAll', { assetIds: ids, userId: creator.id });
    });

    it('trashes nothing when one id is not trashable', async () => {
      const s = space();
      const ids = [newUuid(), newUuid()];
      mocks.sharedSpace.getById.mockResolvedValue(s);
      membership({ [editor.id]: SharedSpaceRole.Editor });
      mocks.sharedSpace.getTrashableContributions.mockResolvedValue([ids[0]]);

      await expect(sut.trashOwnUploads(actor, s.id, { ids })).rejects.toBeInstanceOf(BadRequestException);
      expect(mocks.asset.updateAll).not.toHaveBeenCalled();
      expect(mocks.event.emit).not.toHaveBeenCalled();
    });

    it("with creatorPhotoAction trash, trashes the custodian's photos in the space", async () => {
      const s = { ...space(), creatorPhotoAction: SpaceCreatorPhotoAction.Trash };
      const ids = [newUuid()];
      mocks.sharedSpace.getById.mockResolvedValue(s);
      membership({ [editor.id]: SharedSpaceRole.Editor, [creator.id]: SharedSpaceRole.Owner });
      mocks.user.get.mockResolvedValue(creator as never);
      mocks.sharedSpace.getSpaceCreatorAssets.mockResolvedValue(ids);
      mocks.asset.updateAll.mockResolvedValue();

      await sut.trashOwnUploads(actor, s.id, { ids });

      expect(mocks.sharedSpace.getSpaceCreatorAssets).toHaveBeenCalledWith(s.id, creator.id, ids);
      expect(mocks.sharedSpace.getTrashableContributions).not.toHaveBeenCalled();
      expect(mocks.event.emit).toHaveBeenCalledWith('AssetTrashAll', { assetIds: ids, userId: creator.id });
    });

    it('with creatorPhotoAction trash, trashes nothing once the creator is no longer an owner', async () => {
      const s = { ...space(), creatorPhotoAction: SpaceCreatorPhotoAction.Trash };
      mocks.sharedSpace.getById.mockResolvedValue(s);
      membership({ [editor.id]: SharedSpaceRole.Editor, [creator.id]: SharedSpaceRole.Editor });

      await expect(sut.trashOwnUploads(actor, s.id, { ids: [newUuid()] })).rejects.toBeInstanceOf(ConflictException);
      expect(mocks.sharedSpace.getSpaceCreatorAssets).not.toHaveBeenCalled();
      expect(mocks.asset.updateAll).not.toHaveBeenCalled();
    });
  });

  describe('removeFromAlbums', () => {
    const removeSpace = () => ({ ...space(), creatorPhotoAction: SpaceCreatorPhotoAction.RemoveFromAlbum });

    it("takes the photos out of the custodian's linked albums, as the custodian", async () => {
      const s = removeSpace();
      const [a1, a2] = [newUuid(), newUuid()];
      const [p1, p2] = [newUuid(), newUuid()];
      mocks.sharedSpace.getById.mockResolvedValue(s);
      membership({ [editor.id]: SharedSpaceRole.Editor, [creator.id]: SharedSpaceRole.Owner });
      mocks.user.get.mockResolvedValue(creator as never);
      mocks.sharedSpace.getSpaceAlbumAssets.mockResolvedValue([
        { albumId: a1, assetId: p1 },
        { albumId: a2, assetId: p1 },
        { albumId: a1, assetId: p2 },
      ]);
      mocks.access.album.checkOwnerAccess.mockResolvedValue(new Set([a1, a2]));
      mocks.album.getAssetIds.mockImplementation((albumId: string, ids: string[]) => Promise.resolve(new Set(ids)));
      mocks.album.getById.mockResolvedValue(undefined);

      await sut.removeFromAlbums(actor, s.id, { ids: [p1, p2] });

      expect(mocks.album.removeAssetIds).toHaveBeenCalledWith(a1, [p1, p2]);
      expect(mocks.album.removeAssetIds).toHaveBeenCalledWith(a2, [p1]);
      expect(mocks.asset.updateAll).not.toHaveBeenCalled();
    });

    it('removes nothing when one photo is not in a linked album of the custodian', async () => {
      const s = removeSpace();
      const ids = [newUuid(), newUuid()];
      mocks.sharedSpace.getById.mockResolvedValue(s);
      membership({ [editor.id]: SharedSpaceRole.Editor, [creator.id]: SharedSpaceRole.Owner });
      mocks.user.get.mockResolvedValue(creator as never);
      mocks.sharedSpace.getSpaceAlbumAssets.mockResolvedValue([{ albumId: newUuid(), assetId: ids[0] }]);

      await expect(sut.removeFromAlbums(actor, s.id, { ids })).rejects.toBeInstanceOf(BadRequestException);
      expect(mocks.album.removeAssetIds).not.toHaveBeenCalled();
    });

    it('is refused when the owner chose trash instead', async () => {
      const s = { ...space(), creatorPhotoAction: SpaceCreatorPhotoAction.Trash };
      mocks.sharedSpace.getById.mockResolvedValue(s);
      membership({ [editor.id]: SharedSpaceRole.Editor });

      await expect(sut.removeFromAlbums(actor, s.id, { ids: [newUuid()] })).rejects.toBeInstanceOf(ForbiddenException);
      expect(mocks.sharedSpace.getSpaceAlbumAssets).not.toHaveBeenCalled();
    });
  });
});

import { INTERCEPTORS_METADATA } from '@nestjs/common/constants';
import { Reflector } from '@nestjs/core';
import request from 'supertest';
import { AssetController } from 'src/controllers/asset.controller.js';
import { controllers } from 'src/controllers/index.js';
import { GallerySpaceContributionController } from 'src/gallery/controllers/space-contribution.controller.js';
import { GallerySpaceContributionService } from 'src/gallery/services/space-contribution.service.js';
import { AssetUploadInterceptor } from 'src/middleware/asset-upload.interceptor.js';
import { FileUploadInterceptor } from 'src/middleware/file-upload.interceptor.js';
import { factory } from 'test/small.factory.js';
import { ControllerContext, controllerSetup, mockBaseService } from 'test/utils.js';

describe(GallerySpaceContributionController.name, () => {
  let ctx: ControllerContext;
  const service = mockBaseService(GallerySpaceContributionService);

  beforeAll(async () => {
    ctx = await controllerSetup(GallerySpaceContributionController, [
      { provide: GallerySpaceContributionService, useValue: service },
    ]);
    return () => ctx.close();
  });

  beforeEach(() => {
    service.resetAllMocks();
    ctx.reset();
  });

  it('is mounted before AssetController', () => {
    expect(controllers.indexOf(GallerySpaceContributionController)).toBeLessThan(controllers.indexOf(AssetController));
  });

  // Under the custodian's identity, upstream's x-immich-checksum shortcut would return the id of any custodian photo.
  it('does not mount the checksum shortcut on the upload route', () => {
    const interceptors = new Reflector().get<unknown[]>(
      INTERCEPTORS_METADATA,
      GallerySpaceContributionController.prototype.uploadToSpace,
    );
    expect(interceptors).toEqual([FileUploadInterceptor]);
    expect(interceptors).not.toContain(AssetUploadInterceptor);
  });

  describe('POST /assets/space-contributions/:id', () => {
    it('should be an authenticated route', async () => {
      await request(ctx.getHttpServer()).post(`/assets/space-contributions/${factory.uuid()}`);
      expect(ctx.authenticate).toHaveBeenCalled();
    });

    it('refuses an invalid space id before the upload', async () => {
      const { status } = await request(ctx.getHttpServer()).post('/assets/space-contributions/not-a-uuid');
      expect(status).toBe(400);
      expect(service.getUploader).not.toHaveBeenCalled();
    });
  });

  describe('POST /assets/space-contributions/:id/check', () => {
    it('should be an authenticated route', async () => {
      await request(ctx.getHttpServer()).post(`/assets/space-contributions/${factory.uuid()}/check`);
      expect(ctx.authenticate).toHaveBeenCalled();
    });
  });

  describe('POST /assets/space-contributions/:id/trash', () => {
    it('should be an authenticated route', async () => {
      await request(ctx.getHttpServer()).post(`/assets/space-contributions/${factory.uuid()}/trash`);
      expect(ctx.authenticate).toHaveBeenCalled();
    });

    it('trashes the given ids for the caller', async () => {
      const id = factory.uuid();
      const ids = [factory.uuid()];
      const { status } = await request(ctx.getHttpServer())
        .post(`/assets/space-contributions/${id}/trash`)
        .send({ ids });
      expect(status).toBe(204);
      expect(service.trashOwnUploads).toHaveBeenCalledWith(undefined, id, { ids });
    });
  });

  describe('POST /assets/space-contributions/:id/remove-from-albums', () => {
    it('should be an authenticated route', async () => {
      await request(ctx.getHttpServer()).post(`/assets/space-contributions/${factory.uuid()}/remove-from-albums`);
      expect(ctx.authenticate).toHaveBeenCalled();
    });

    it('removes the given ids for the caller', async () => {
      const id = factory.uuid();
      const ids = [factory.uuid()];
      const { status } = await request(ctx.getHttpServer())
        .post(`/assets/space-contributions/${id}/remove-from-albums`)
        .send({ ids });
      expect(status).toBe(204);
      expect(service.removeFromAlbums).toHaveBeenCalledWith(undefined, id, { ids });
    });
  });
});

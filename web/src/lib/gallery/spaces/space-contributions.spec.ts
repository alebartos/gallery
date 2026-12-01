import { canTrashOwnUploads, canUploadToSpace } from '#lib/gallery/spaces/space-contributions.ts';
import { uploadTarget } from '#lib/gallery/spaces/upload-target.ts';
import { factory } from '#test/unit/factories.ts';
import { SharedSpaceRole, checkBulkUpload, checkUploadToSpace } from '@immich/sdk';

vi.mock('@immich/sdk', async (orig) => ({
  ...(await orig<typeof import('@immich/sdk')>()),
  checkBulkUpload: vi.fn(),
  checkUploadToSpace: vi.fn(),
}));

describe('space contributions', () => {
  const both = factory.sharedSpace({ contributionsOwnedBySpace: true, contributorsCanTrashOwnUploads: true });

  it.each([
    [SharedSpaceRole.Owner, true],
    [SharedSpaceRole.Editor, true],
    [SharedSpaceRole.Viewer, false],
    [undefined, false],
  ])('a %s may upload and trash: %s', (role, allowed) => {
    expect(canUploadToSpace(both, role)).toBe(allowed);
    expect(canTrashOwnUploads(both, role)).toBe(allowed);
  });

  it('reads fields an older server lacks as off', () => {
    const old = factory.sharedSpace();
    delete old.contributionsOwnedBySpace;
    delete old.contributorsCanTrashOwnUploads;
    expect(canUploadToSpace(old, SharedSpaceRole.Owner)).toBe(false);
    expect(canTrashOwnUploads(old, SharedSpaceRole.Owner)).toBe(false);
  });

  it('needs uploads on before trash', () => {
    const trashOnly = factory.sharedSpace({ contributionsOwnedBySpace: false, contributorsCanTrashOwnUploads: true });
    expect(canTrashOwnUploads(trashOnly, SharedSpaceRole.Editor)).toBe(false);
  });

  it('sends a space upload and its duplicate check to the space routes', async () => {
    const dto = { assets: [{ id: 'a', checksum: 'c' }] };

    expect(uploadTarget('space-1').path).toBe('/assets/space-contributions/space-1');
    await uploadTarget('space-1').check(dto);
    expect(checkUploadToSpace).toHaveBeenCalledWith({ id: 'space-1', assetBulkUploadCheckDto: dto });

    expect(uploadTarget().path).toBe('/assets');
    await uploadTarget().check(dto);
    expect(checkBulkUpload).toHaveBeenCalledWith({ assetBulkUploadCheckDto: dto });
  });
});

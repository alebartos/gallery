import { checkBulkUpload, checkUploadToSpace, type AssetBulkUploadCheckDto } from '@immich/sdk';

// Space contributors (specs/2026-12-01-space-contributors-design.md): the space route checks duplicates against the
// space only, and the upload lands in the space custodian's library.
/** Where the uploader sends a file: upstream's `/assets`, or a space's contribution route. */
export const uploadTarget = (spaceId?: string) => ({
  path: spaceId ? `/assets/space-contributions/${spaceId}` : '/assets',
  check: (assetBulkUploadCheckDto: AssetBulkUploadCheckDto) =>
    spaceId
      ? checkUploadToSpace({ id: spaceId, assetBulkUploadCheckDto })
      : checkBulkUpload({ assetBulkUploadCheckDto }),
});

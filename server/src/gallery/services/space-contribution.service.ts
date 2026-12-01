import { BadRequestException, ConflictException, ForbiddenException, Injectable } from '@nestjs/common';
import { BulkIdsDto } from 'src/dtos/asset-ids.response.dto.js';
import {
  AssetBulkUploadCheckResponseDto,
  AssetMediaStatus,
  AssetRejectReason,
  AssetUploadAction,
} from 'src/dtos/asset-media-response.dto.js';
import { AssetBulkUploadCheckDto, AssetMediaCreateDto } from 'src/dtos/asset-media.dto.js';
import { AuthDto } from 'src/dtos/auth.dto.js';
import { AssetStatus, AssetVisibility, JobName, SharedSpaceActivityType, SharedSpaceRole } from 'src/enum.js';
import { SpaceContributionUploadResponseDto } from 'src/gallery/dtos/space-contribution.dto.js';
import { AssetMediaService } from 'src/services/asset-media.service.js';
import type { UploadFile } from 'src/types.js';
import { fromChecksum } from 'src/utils/request.js';

type Space = {
  id: string;
  createdById: string;
  contributionsOwnedBySpace: boolean;
  contributorsCanTrashOwnUploads: boolean;
  contributorsCanTrashSpaceAssets: boolean;
};

/**
Space contributors (specs/2026-12-01-space-contributors-design.md): an Editor or Owner uploads into a space, and the
upload belongs to the space's custodian (its creator, while they are an Owner of it). The uploader may later move their
own uploads to the trash when the space allows it, or any of the custodian's photos in the space when the owner allows
that too (§2.3). Every gate is here; the truth table is §2.2 of the design.

It extends AssetMediaService to run upstream's upload unchanged under the custodian's identity. AssetMediaService
registers no job or event handler, so nothing runs twice.
*/
@Injectable()
export class GallerySpaceContributionService extends AssetMediaService {
  /** The identity an upload into this space runs as. Called by the upload guard before the file is written. */
  async getUploader(auth: AuthDto, spaceId: string): Promise<AuthDto> {
    const space = await this.requireContributor(auth, spaceId);
    return this.getCustodian(space);
  }

  /** Uploads with upstream's code as `uploader` (from getUploader), then links the photo into the space. */
  async uploadToSpace(
    actor: AuthDto,
    uploader: AuthDto,
    spaceId: string,
    dto: AssetMediaCreateDto,
    file: UploadFile,
    sidecarFile?: UploadFile,
  ): Promise<SpaceContributionUploadResponseDto> {
    const visibility = dto.visibility ?? AssetVisibility.Timeline;
    try {
      // Hidden is the motion part of a live photo. Archive and Locked are the custodian's own choices to make.
      if (visibility !== AssetVisibility.Timeline && visibility !== AssetVisibility.Hidden) {
        throw new BadRequestException('A space upload goes to the timeline, or is the motion part of a live photo');
      }
      // The motion part must be this uploader's own upload into this space, not any photo the custodian owns.
      if (
        dto.livePhotoVideoId &&
        !(await this.sharedSpaceRepository.isContribution(spaceId, dto.livePhotoVideoId, actor.user.id))
      ) {
        throw new BadRequestException('The live photo video must be your own upload into this space');
      }
    } catch (error) {
      await this.jobRepository.queue({
        name: JobName.FileDelete,
        data: { files: [file.originalPath, sidecarFile?.originalPath] },
      });
      throw error;
    }

    // isFavorite would write the custodian's favorite, which is theirs to set.
    const response = await this.uploadAsset(uploader, { ...dto, isFavorite: false }, file, sidecarFile);

    if (response.status === AssetMediaStatus.DUPLICATE) {
      const inSpace = await this.sharedSpaceRepository.isAssetInSpace(spaceId, response.id);
      return inSpace ? response : { status: AssetMediaStatus.DUPLICATE };
    }

    const link = visibility === AssetVisibility.Timeline;
    await this.sharedSpaceRepository.addContribution({
      spaceId,
      assetId: response.id,
      uploadedById: actor.user.id,
      link,
    });
    if (link) {
      await this.sharedSpaceRepository.update(spaceId, { lastActivityAt: new Date() });
      await this.sharedSpaceRepository.logActivity({
        spaceId,
        userId: actor.user.id,
        type: SharedSpaceActivityType.AssetAdd,
        data: { count: 1, assetIds: [response.id] },
      });
      const space = await this.sharedSpaceRepository.getById(spaceId);
      if (space?.faceRecognitionEnabled) {
        await this.jobRepository.queue({ name: JobName.SharedSpaceFaceMatch, data: { spaceId, assetId: response.id } });
      }
    }

    return response;
  }

  /** upstream's bulk-upload-check, but a duplicate is reported only when the photo is already in this space. */
  async checkUpload(
    auth: AuthDto,
    spaceId: string,
    dto: AssetBulkUploadCheckDto,
  ): Promise<AssetBulkUploadCheckResponseDto> {
    const custodian = await this.getUploader(auth, spaceId);
    const duplicates = await this.sharedSpaceRepository.getSpaceDuplicatesByChecksums(
      spaceId,
      custodian.user.id,
      dto.assets.map(({ checksum }) => fromChecksum(checksum)),
    );
    const byChecksum = new Map(duplicates.map(({ id, checksum }) => [checksum.toString('hex'), id]));
    return {
      results: dto.assets.map(({ id, checksum }) => {
        const assetId = byChecksum.get(fromChecksum(checksum).toString('hex'));
        return assetId
          ? { id, action: AssetUploadAction.REJECT, reason: AssetRejectReason.DUPLICATE, assetId, isTrashed: false }
          : { id, action: AssetUploadAction.ACCEPT };
      }),
    };
  }

  /** The ids among dto.ids the caller may move to the trash now; empty when the space does not allow it. */
  async getTrashable(auth: AuthDto, spaceId: string, dto: BulkIdsDto): Promise<BulkIdsDto> {
    const space = await this.requireContributor(auth, spaceId);
    if (!space.contributorsCanTrashOwnUploads) {
      return { ids: [] };
    }
    return { ids: await this.trashableIds(auth, space, [...new Set(dto.ids)]) };
  }

  /** Moves photos of this space to the custodian's trash, as getTrashable allows. All or nothing. */
  async trashOwnUploads(auth: AuthDto, spaceId: string, dto: BulkIdsDto): Promise<void> {
    const space = await this.requireContributor(auth, spaceId);
    if (!space.contributorsCanTrashOwnUploads) {
      throw new ForbiddenException('This space does not let members trash their uploads');
    }

    const ids = [...new Set(dto.ids)];
    const trashable = await this.trashableIds(auth, space, ids);
    if (trashable.length !== ids.length) {
      throw new BadRequestException(
        space.contributorsCanTrashSpaceAssets
          ? "Only the space creator's own photos in this space can be moved to the trash"
          : 'Only your own uploads into this space can be moved to the trash, and not once they are in an album or another space',
      );
    }

    // AssetService.deleteAll with force: false, run as the custodian: the photos land in their trash, and upstream's
    // trash listeners (sync, websocket, audit) see the owner as the actor.
    await this.assetRepository.updateAll(ids, { deletedAt: new Date(), status: AssetStatus.Trashed });
    await this.eventRepository.emit('AssetTrashAll', { assetIds: ids, userId: space.createdById });
    await this.sharedSpaceRepository.logActivity({
      spaceId,
      userId: auth.user.id,
      type: SharedSpaceActivityType.AssetRemove,
      data: { count: ids.length, trashed: true },
    });
  }

  /**
  With contributorsCanTrashSpaceAssets: any of the custodian's own photos in the space, also when they are in an album
  or another space, and only while the custodian is an Owner (409 otherwise). Without it: the caller's own uploads.
  */
  private async trashableIds(auth: AuthDto, space: Space, ids: string[]): Promise<string[]> {
    if (space.contributorsCanTrashSpaceAssets) {
      const custodian = await this.getCustodian(space);
      return this.sharedSpaceRepository.getTrashableSpaceAssets(space.id, custodian.user.id, ids);
    }
    return this.sharedSpaceRepository.getTrashableContributions(space.id, auth.user.id, space.createdById, ids);
  }

  /** A member with role Editor or above, in a space whose owner turned contributions on. */
  private async requireContributor(auth: AuthDto, spaceId: string): Promise<Space> {
    if (auth.sharedLink) {
      throw new ForbiddenException('A shared link cannot contribute to a space');
    }
    const [space, member] = await Promise.all([
      this.sharedSpaceRepository.getById(spaceId),
      this.sharedSpaceRepository.getMember(spaceId, auth.user.id),
    ]);
    if (!space || !member) {
      throw new ForbiddenException('Not a member of this space');
    }
    if (member.role !== SharedSpaceRole.Owner && member.role !== SharedSpaceRole.Editor) {
      throw new ForbiddenException('Insufficient role');
    }
    if (!space.contributionsOwnedBySpace) {
      throw new ForbiddenException('This space does not take uploads from its members');
    }
    return space;
  }

  /**
  The custodian is the space's creator while they are an Owner of it. Otherwise uploads stop (409) rather than land in
  someone else's library. The acting identity carries no admin right, session or API key of its own.
  */
  private async getCustodian(space: Space): Promise<AuthDto> {
    const member = await this.sharedSpaceRepository.getMember(space.id, space.createdById);
    const user =
      member?.role === SharedSpaceRole.Owner ? await this.userRepository.get(space.createdById, {}) : undefined;
    if (!user) {
      throw new ConflictException('This space has no custodian: its creator is no longer an owner of it');
    }
    return {
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        isAdmin: false,
        quotaUsageInBytes: user.quotaUsageInBytes,
        quotaSizeInBytes: user.quotaSizeInBytes,
      },
    };
  }
}

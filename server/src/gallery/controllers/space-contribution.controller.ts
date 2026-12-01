import {
  BadRequestException,
  Body,
  CanActivate,
  Controller,
  ExecutionContext,
  HttpCode,
  HttpStatus,
  Injectable,
  Param,
  ParseFilePipe,
  Post,
  Res,
  UploadedFiles,
  UseGuards,
  UseInterceptors,
  createParamDecorator,
} from '@nestjs/common';
import { ApiBody, ApiConsumes, ApiResponse, ApiTags } from '@nestjs/swagger';
import { type Response } from 'express';
import z from 'zod';
import { Endpoint, HistoryBuilder } from 'src/decorators.js';
import { BulkIdsDto } from 'src/dtos/asset-ids.response.dto.js';
import { AssetBulkUploadCheckResponseDto, AssetMediaStatus } from 'src/dtos/asset-media-response.dto.js';
import { AssetBulkUploadCheckDto, AssetMediaCreateDto } from 'src/dtos/asset-media.dto.js';
import type { AuthDto } from 'src/dtos/auth.dto.js';
import { ApiTag, Permission, RouteKey } from 'src/enum.js';
import { SpaceContributionUploadResponseDto } from 'src/gallery/dtos/space-contribution.dto.js';
import { GallerySpaceContributionService } from 'src/gallery/services/space-contribution.service.js';
import { Auth, Authenticated, AuthenticatedRequest } from 'src/middleware/auth.guard.js';
import { FileUploadInterceptor, getFiles } from 'src/middleware/file-upload.interceptor.js';
import type { UploadFiles } from 'src/types.js';
import { FileNotEmptyValidator, UUIDParamDto } from 'src/validation.js';

type ContributionRequest = AuthenticatedRequest & { spaceContributor?: AuthDto };

/**
Runs after the global AuthGuard and before FileUploadInterceptor (guards precede interceptors), so the file is written
to the custodian's upload folder and checked against the custodian's quota. The caller moves to `spaceContributor`.
A refused request never reaches multer, so no file is written.
*/
@Injectable()
export class SpaceContributionUploadGuard implements CanActivate {
  constructor(private service: GallerySpaceContributionService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<ContributionRequest>();
    const spaceId = z.uuidv4().safeParse(request.params.id);
    if (!spaceId.success) {
      throw new BadRequestException('Invalid space id');
    }
    const uploader = await this.service.getUploader(request.user, spaceId.data);
    request.spaceContributor = request.user;
    request.user = uploader;
    return true;
  }
}

const SpaceContributor = createParamDecorator(
  (_data, context: ExecutionContext): AuthDto =>
    context.switchToHttp().getRequest<ContributionRequest>().spaceContributor!,
);

// Under `assets`, because FileUploadInterceptor picks its multer handler from the controller's route. Mounted before
// AssetController (src/gallery/index.ts). Upstream's AssetUploadInterceptor (the x-immich-checksum shortcut) is left
// out on purpose: under the custodian's identity it would hand back the id of any custodian photo.
@ApiTags(ApiTag.Assets)
@Controller(RouteKey.Asset)
export class GallerySpaceContributionController {
  constructor(private service: GallerySpaceContributionService) {}

  @Post('space-contributions/:id')
  @Authenticated({ permission: Permission.AssetUpload })
  @UseGuards(SpaceContributionUploadGuard)
  @UseInterceptors(FileUploadInterceptor)
  @ApiConsumes('multipart/form-data')
  @ApiBody({ description: 'Asset Upload Information', type: AssetMediaCreateDto })
  @ApiResponse({ status: 200, description: 'Asset is a duplicate', type: SpaceContributionUploadResponseDto })
  @ApiResponse({ status: 201, description: 'Asset uploaded successfully', type: SpaceContributionUploadResponseDto })
  @Endpoint({
    summary: 'Upload a photo into a space',
    description:
      "Uploads a new asset into a space as one of its editors or owners. The asset belongs to the space's custodian, its creator, and counts against their quota. Needs the space setting contributionsOwnedBySpace. Responds 409 when the creator is no longer an owner of the space.",
    history: new HistoryBuilder().added('v1').beta('v1'),
  })
  async uploadToSpace(
    @SpaceContributor() actor: AuthDto,
    @Auth() uploader: AuthDto,
    @Param() { id }: UUIDParamDto,
    @UploadedFiles(new ParseFilePipe({ validators: [new FileNotEmptyValidator(['assetData'])] })) files: UploadFiles,
    @Body() dto: AssetMediaCreateDto,
    @Res({ passthrough: true }) res: Response,
  ): Promise<SpaceContributionUploadResponseDto> {
    const { file, sidecarFile } = getFiles(files);
    const response = await this.service.uploadToSpace(actor, uploader, id, dto, file, sidecarFile);
    if (response.status === AssetMediaStatus.DUPLICATE) {
      res.status(HttpStatus.OK);
    }
    return response;
  }

  @Post('space-contributions/:id/check')
  @Authenticated({ permission: Permission.AssetUpload })
  @HttpCode(HttpStatus.OK)
  @Endpoint({
    summary: 'Check uploads into a space for duplicates',
    description:
      'Like the bulk upload check, but reports a duplicate only when the photo is already in the space. Same access as uploading into the space.',
    history: new HistoryBuilder().added('v1').beta('v1'),
  })
  checkUploadToSpace(
    @Auth() auth: AuthDto,
    @Param() { id }: UUIDParamDto,
    @Body() dto: AssetBulkUploadCheckDto,
  ): Promise<AssetBulkUploadCheckResponseDto> {
    return this.service.checkUpload(auth, id, dto);
  }

  @Post('space-contributions/:id/trashable')
  @Authenticated({ permission: Permission.AssetDelete })
  @HttpCode(HttpStatus.OK)
  @Endpoint({
    summary: 'Which of these photos you may move to the trash',
    description:
      "Returns the ids among the given ones that the caller may move to the trash now: their own uploads into the space, or with creatorPhotoAction 'trash' any of the custodian's own photos shown in it. Same access as the trash route; empty when the space does not let members trash their uploads.",
    history: new HistoryBuilder().added('v1').beta('v1'),
  })
  getTrashableUploads(
    @Auth() auth: AuthDto,
    @Param() { id }: UUIDParamDto,
    @Body() dto: BulkIdsDto,
  ): Promise<BulkIdsDto> {
    return this.service.getTrashable(auth, id, dto);
  }

  @Post('space-contributions/:id/trash')
  @Authenticated({ permission: Permission.AssetDelete })
  @HttpCode(HttpStatus.NO_CONTENT)
  @Endpoint({
    summary: 'Move your uploads into a space to the trash',
    description:
      "Moves photos of the space to the custodian's trash. Needs the space setting contributionsOwnedBySpace, and contributorsCanTrashOwnUploads or creatorPhotoAction 'trash'. With 'trash' any of the custodian's own photos shown in the space qualifies, directly or through a linked album, while the custodian is an owner (409 otherwise); without it only the caller's own uploads that are in no album or other space do. Responds 400, trashing nothing, when any photo does not qualify.",
    history: new HistoryBuilder().added('v1').beta('v1'),
  })
  trashOwnUploads(@Auth() auth: AuthDto, @Param() { id }: UUIDParamDto, @Body() dto: BulkIdsDto): Promise<void> {
    return this.service.trashOwnUploads(auth, id, dto);
  }

  @Post('space-contributions/:id/removable')
  @Authenticated({ permission: Permission.AlbumAssetDelete })
  @HttpCode(HttpStatus.OK)
  @Endpoint({
    summary: "Which of these photos you may remove from the space's albums",
    description:
      "Returns the ids among the given ones that are the custodian's own photos in albums of theirs linked to the space, when the space's creatorPhotoAction is 'removeFromAlbum'; empty otherwise. 409 when the creator is no longer an owner.",
    history: new HistoryBuilder().added('v1').beta('v1'),
  })
  getRemovableFromSpaceAlbums(
    @Auth() auth: AuthDto,
    @Param() { id }: UUIDParamDto,
    @Body() dto: BulkIdsDto,
  ): Promise<BulkIdsDto> {
    return this.service.getRemovable(auth, id, dto);
  }

  @Post('space-contributions/:id/remove-from-albums')
  @Authenticated({ permission: Permission.AlbumAssetDelete })
  @HttpCode(HttpStatus.NO_CONTENT)
  @Endpoint({
    summary: "Remove photos from the space's albums",
    description:
      "Takes the custodian's own photos out of every album of theirs linked to the space, so they leave the space and stay in the custodian's library. Needs creatorPhotoAction 'removeFromAlbum' (403 otherwise) and a custodian (409). Responds 400, removing nothing, when any photo does not qualify.",
    history: new HistoryBuilder().added('v1').beta('v1'),
  })
  removeFromSpaceAlbums(@Auth() auth: AuthDto, @Param() { id }: UUIDParamDto, @Body() dto: BulkIdsDto): Promise<void> {
    return this.service.removeFromAlbums(auth, id, dto);
  }
}

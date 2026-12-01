import { BadRequestException, Injectable } from '@nestjs/common';
import { AuthDto } from 'src/dtos/auth.dto.js';
import { SpaceOnlyDto } from 'src/gallery/dtos/space-contribution.dto.js';
import { BaseService } from 'src/services/base.service.js';

/**
Space-only accounts (specs/2026-12-01-space-contributors-design.md §6): an admin marks an account as having no library
of its own. The enforcement is the AssetUpload narrowing in checkAccess; this service only reads and sets the mark.
*/
@Injectable()
export class GallerySpaceOnlyService extends BaseService {
  async getMine(auth: AuthDto): Promise<SpaceOnlyDto> {
    return { spaceOnly: await this.accessRepository.sharedSpace.isSpaceOnly(auth.user.id) };
  }

  async get(userId: string): Promise<SpaceOnlyDto> {
    await this.requireUser(userId);
    return { spaceOnly: await this.accessRepository.sharedSpace.isSpaceOnly(userId) };
  }

  async set(userId: string, dto: SpaceOnlyDto): Promise<SpaceOnlyDto> {
    const user = await this.requireUser(userId);
    // An admin keeps a library: an admin account without one could not use most of the server.
    if (dto.spaceOnly && user.isAdmin) {
      throw new BadRequestException('An admin account cannot be space-only');
    }
    await this.sharedSpaceRepository.setSpaceOnly(userId, dto.spaceOnly);
    return dto;
  }

  private async requireUser(userId: string) {
    const user = await this.userRepository.get(userId, {});
    if (!user) {
      throw new BadRequestException('User not found');
    }
    return user;
  }
}

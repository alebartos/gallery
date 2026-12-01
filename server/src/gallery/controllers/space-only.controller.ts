import { Body, Controller, Get, Param, Put } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Endpoint, HistoryBuilder } from 'src/decorators.js';
import type { AuthDto } from 'src/dtos/auth.dto.js';
import { ApiTag, Permission } from 'src/enum.js';
import { SpaceOnlyDto } from 'src/gallery/dtos/space-contribution.dto.js';
import { GallerySpaceOnlyService } from 'src/gallery/services/space-only.service.js';
import { Auth, Authenticated } from 'src/middleware/auth.guard.js';
import { UUIDParamDto } from 'src/validation.js';

// Space-only accounts (specs/2026-12-01-space-contributors-design.md §6). Mounted before upstream's user controllers
// (src/gallery/index.ts), so `users/me/space-only` is not read as `users/:id`.
@ApiTags(ApiTag.Users)
@Controller()
export class GallerySpaceOnlyController {
  constructor(private service: GallerySpaceOnlyService) {}

  @Get('users/me/space-only')
  @Authenticated({ permission: Permission.UserRead })
  @Endpoint({
    summary: 'Whether my account is space-only',
    description: 'A space-only account has no library of its own and uploads only into spaces.',
    history: new HistoryBuilder().added('v1').beta('v1'),
  })
  getMySpaceOnly(@Auth() auth: AuthDto): Promise<SpaceOnlyDto> {
    return this.service.getMine(auth);
  }

  @Get('admin/users/:id/space-only')
  @Authenticated({ permission: Permission.AdminUserRead, admin: true })
  @Endpoint({
    summary: 'Whether a user is space-only',
    description: 'A space-only account has no library of its own and uploads only into spaces.',
    history: new HistoryBuilder().added('v1').beta('v1'),
  })
  getUserSpaceOnly(@Param() { id }: UUIDParamDto): Promise<SpaceOnlyDto> {
    return this.service.get(id);
  }

  @Put('admin/users/:id/space-only')
  @Authenticated({ permission: Permission.AdminUserUpdate, admin: true })
  @Endpoint({
    summary: 'Make a user space-only, or give them their library back',
    description:
      'A space-only account cannot upload into a library of its own; it can still upload into spaces whose owner allows it. Nothing already in the library is deleted. Not allowed for an admin.',
    history: new HistoryBuilder().added('v1').beta('v1'),
  })
  setUserSpaceOnly(@Param() { id }: UUIDParamDto, @Body() dto: SpaceOnlyDto): Promise<SpaceOnlyDto> {
    return this.service.set(id, dto);
  }
}

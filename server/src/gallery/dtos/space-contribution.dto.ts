import { createZodDto } from 'nestjs-zod';
import z from 'zod';
import { AssetMediaResponseDto } from 'src/dtos/asset-media-response.dto.js';

// Upstream's AssetMediaResponseDto with `id` optional: a duplicate of a photo outside the space comes back without it,
// so a contributor never learns the id of a custodian photo they cannot read
// (specs/2026-12-01-space-contributors-design.md, "Duplicates").
const SpaceContributionUploadResponseSchema = AssetMediaResponseDto.schema
  .extend({ id: z.uuidv4().optional().describe('Asset ID; absent for a duplicate of a photo outside the space') })
  .meta({ id: 'SpaceContributionUploadResponseDto' });

export class SpaceContributionUploadResponseDto extends createZodDto(SpaceContributionUploadResponseSchema) {}

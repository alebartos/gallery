import { CreateDateColumn, ForeignKeyColumn, Table, Timestamp, type Generated } from '@immich/sql-tools';
import { AssetTable } from 'src/schema/tables/asset.table.js';
import { SharedSpaceTable } from 'src/schema/tables/shared-space.table.js';
import { UserTable } from 'src/schema/tables/user.table.js';

// A photo a member uploaded into a space on the space owner's behalf (specs/2026-12-01-space-contributors-design.md).
// The asset belongs to the space's custodian; this row only remembers who uploaded it, which is what lets the uploader
// move it to the trash while the space allows it. It outlives the uploader's account (uploadedById → NULL).
@Table('shared_space_contribution')
export class SharedSpaceContributionTable {
  // index: false, spaceId leads the composite PK.
  @ForeignKeyColumn(() => SharedSpaceTable, { onDelete: 'CASCADE', onUpdate: 'CASCADE', primary: true, index: false })
  spaceId!: string;

  @ForeignKeyColumn(() => AssetTable, { onDelete: 'CASCADE', onUpdate: 'CASCADE', primary: true })
  assetId!: string;

  @ForeignKeyColumn(() => UserTable, { onDelete: 'SET NULL', onUpdate: 'CASCADE', nullable: true })
  uploadedById!: string | null;

  @CreateDateColumn()
  createdAt!: Generated<Timestamp>;
}

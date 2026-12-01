import { CreateDateColumn, ForeignKeyColumn, Table, Timestamp, type Generated } from '@immich/sql-tools';
import { UserTable } from 'src/schema/tables/user.table.js';

// A space-only account: no library of its own, uploads only into spaces as a contributor
// (specs/2026-12-01-space-contributors-design.md §6). Set by an admin.
@Table('user_space_only')
export class UserSpaceOnlyTable {
  // index: false, it is the primary key.
  @ForeignKeyColumn(() => UserTable, { onDelete: 'CASCADE', onUpdate: 'CASCADE', primary: true, index: false })
  userId!: string;

  @CreateDateColumn()
  createdAt!: Generated<Timestamp>;
}

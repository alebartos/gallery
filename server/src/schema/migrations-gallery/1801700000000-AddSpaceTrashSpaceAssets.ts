import { Kysely, sql } from 'kysely';

// Space contributors (specs/2026-12-01-space-contributors-design.md §2.3): the owner may also let contributors move
// the custodian's own photos in the space to the custodian's trash. Owner-only switch, off by default.
export async function up(db: Kysely<any>): Promise<void> {
  await sql`ALTER TABLE "shared_space" ADD "contributorsCanTrashSpaceAssets" boolean NOT NULL DEFAULT false;`.execute(db);
}

// An older Gallery ignores the column: contributors trash only their own uploads again.
export async function down(db: Kysely<any>): Promise<void> {
  await sql`ALTER TABLE "shared_space" DROP COLUMN "contributorsCanTrashSpaceAssets";`.execute(db);
}

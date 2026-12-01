import { Kysely, sql } from 'kysely';

// Space contributors (specs/2026-12-01-space-contributors-design.md §2.3): the switch letting contributors trash the
// creator's photos becomes one choice, so removing from the space's albums and trashing are never on together.
export async function up(db: Kysely<any>): Promise<void> {
  await sql`ALTER TABLE "shared_space" ADD "creatorPhotoAction" character varying NOT NULL DEFAULT 'none';`.execute(db);
  await sql`UPDATE "shared_space" SET "creatorPhotoAction" = 'trash' WHERE "contributorsCanTrashSpaceAssets";`.execute(
    db,
  );
  await sql`ALTER TABLE "shared_space" DROP COLUMN "contributorsCanTrashSpaceAssets";`.execute(db);
}

// An older Gallery knows only the trash switch: removal from albums turns off.
export async function down(db: Kysely<any>): Promise<void> {
  await sql`ALTER TABLE "shared_space" ADD "contributorsCanTrashSpaceAssets" boolean NOT NULL DEFAULT false;`.execute(
    db,
  );
  await sql`UPDATE "shared_space" SET "contributorsCanTrashSpaceAssets" = true WHERE "creatorPhotoAction" = 'trash';`.execute(
    db,
  );
  await sql`ALTER TABLE "shared_space" DROP COLUMN "creatorPhotoAction";`.execute(db);
}

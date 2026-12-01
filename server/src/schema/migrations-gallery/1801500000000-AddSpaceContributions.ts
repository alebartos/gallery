import { Kysely, sql } from 'kysely';

// Space contributors (specs/2026-12-01-space-contributors-design.md): two owner switches on the space, and one row per
// photo a member uploaded into it on the space owner's behalf. Both switches start off, so nothing changes until an
// owner turns them on.
export async function up(db: Kysely<any>): Promise<void> {
  await sql`ALTER TABLE "shared_space" ADD "contributionsOwnedBySpace" boolean NOT NULL DEFAULT false;`.execute(db);
  await sql`ALTER TABLE "shared_space" ADD "contributorsCanTrashOwnUploads" boolean NOT NULL DEFAULT false;`.execute(
    db,
  );
  await sql`CREATE TABLE "shared_space_contribution" (
  "spaceId" uuid NOT NULL,
  "assetId" uuid NOT NULL,
  "uploadedById" uuid,
  "createdAt" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "shared_space_contribution_spaceId_fkey" FOREIGN KEY ("spaceId") REFERENCES "shared_space" ("id") ON UPDATE CASCADE ON DELETE CASCADE,
  CONSTRAINT "shared_space_contribution_assetId_fkey" FOREIGN KEY ("assetId") REFERENCES "asset" ("id") ON UPDATE CASCADE ON DELETE CASCADE,
  CONSTRAINT "shared_space_contribution_uploadedById_fkey" FOREIGN KEY ("uploadedById") REFERENCES "user" ("id") ON UPDATE CASCADE ON DELETE SET NULL,
  CONSTRAINT "shared_space_contribution_pkey" PRIMARY KEY ("spaceId", "assetId")
);`.execute(db);
  await sql`CREATE INDEX "shared_space_contribution_assetId_idx" ON "shared_space_contribution" ("assetId");`.execute(
    db,
  );
  await sql`CREATE INDEX "shared_space_contribution_uploadedById_idx" ON "shared_space_contribution" ("uploadedById");`.execute(
    db,
  );
}

// The contributed photos are already ordinary photos of the space owner, which is what an older Gallery and stock
// Immich expect, so nothing moves back. Only the attribution and the switches go.
export async function down(db: Kysely<any>): Promise<void> {
  await sql`DROP TABLE "shared_space_contribution";`.execute(db);
  await sql`ALTER TABLE "shared_space" DROP COLUMN "contributorsCanTrashOwnUploads";`.execute(db);
  await sql`ALTER TABLE "shared_space" DROP COLUMN "contributionsOwnedBySpace";`.execute(db);
}

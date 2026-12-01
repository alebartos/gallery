import { Kysely, sql } from 'kysely';

// Space-only accounts (specs/2026-12-01-space-contributors-design.md §6): a user listed here has no library of their
// own. They take part in spaces, and their own uploads are refused. A fork table, so user stays upstream's.
export async function up(db: Kysely<any>): Promise<void> {
  await sql`CREATE TABLE "user_space_only" (
  "userId" uuid NOT NULL,
  "createdAt" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "user_space_only_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user" ("id") ON UPDATE CASCADE ON DELETE CASCADE,
  CONSTRAINT "user_space_only_pkey" PRIMARY KEY ("userId")
);`.execute(db);
}

// An older Gallery has no such account: the users get their library back.
export async function down(db: Kysely<any>): Promise<void> {
  await sql`DROP TABLE "user_space_only";`.execute(db);
}

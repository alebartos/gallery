# Space contributors: uploads owned by the Space, removable by their uploader, and Space-only accounts

- **Discussion:** [open-noodle/gallery#1369](https://github.com/open-noodle/gallery/discussions/1369)
  — "[Feature] Space contributors: upload and remove photos that belong to the Space owner"
- **Related:** #1215 (role model for clubs and families), #1312 (delete on mixed ownership), #631
  (club photographer use case)
- **Date:** 2026-12-01
- **Scope:** server (`server/`) + web (`web/`). Mobile is a follow-up (see §3.3).
- **Status:** draft. It goes to review after the maintainers answer the open questions in §11. No
  code before that.
- **Authoring note:** drafted with AI assistance (Claude), per CONTRIBUTING's spec-first policy.

---

## 1. Problem

A Space owner works with someone who produces photos for them: an event photographer, a club's
volunteer, a relative scanning prints. The owner wants that person to:

1. **add** photos straight into a chosen Space;
2. **remove** the photos they added there, such as rejects, mistakes and the wrong event;
3. do nothing else: no personal library, no phone backup, no view of the owner's other photos.

The owner also wants the photos to be **theirs**. They live in the owner's library and count against
the owner's quota, and the owner can archive, edit, favorite and delete them. They stay when the
contributor's account is removed.

Today none of this is possible:

| Need                                     | Today                                                                                                                                                                                                                       |
| ---------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Add into the Space, owned by the owner   | An Editor adds from **their own** library (`SharedSpaceService.addAssets`, `requireSpaceShareAccess`: owner ∪ partner). The asset keeps `ownerId = editor` and is linked by reference.                                      |
| Remove what they added                   | Removing from the Space (`removeAssets`, Editor) unlinks it. The asset stays in the uploader's library. Trashing is owner-only (`Permission.AssetDelete` → `checkOwnerAccess`, not widened in `access-grants.ts`).            |
| No personal library                      | Every account has one. `Permission.AssetUpload` is `ids.has(auth.user.id)`.                                                                                                                                                 |
| Upload shared link (closest existing fit) | Ownership is right (the link's `auth.user` is the link creator), but nothing can be removed, the link is not tied to a person, and it is bearer-only.                                                                       |

## 2. The authority rule

Two new per-Space settings and one per-user setting. All are off by default (CLAUDE.md rule 7).

- `shared_space.contributionsOwnedBySpace` (boolean, default false, **Owner-only** to change). When
  true, members with role ≥ Editor may upload **into** the Space. The new asset's `ownerId` is the
  Space's **custodian** (§2.1).
- `shared_space.contributorsCanTrashOwnUploads` (boolean, default false, **Owner-only** to change;
  meaningful only when the first setting is true). When true, a member may move to trash an asset
  they uploaded into this Space through the route above.
- `user_space_only.userId` (fork table, admin-only to set). The account has no personal library (§6).

### 2.1 Custodian

A Space can have several Owners, and an asset has exactly one `ownerId`. The custodian is
`shared_space.custodianId`, which defaults to `createdById` and can be changed by an Owner to another
Owner member. If the custodian stops being an Owner member of the Space, contribution uploads are
refused with 409 until an Owner picks a new custodian. They never fall back silently to someone
else. Assets already contributed keep their owner.

### 2.2 Truth table

Every row is enforced on the server. "Own upload" means a row in `shared_space_contribution` with
`(spaceId, assetId, uploadedById = actor)`.

| #   | Operation                                     | Owner (custodian) | Owner (not custodian) | Editor | Viewer | Non-member | Admin, non-member |
| --- | --------------------------------------------- | ----------------- | --------------------- | ------ | ------ | ---------- | ----------------- |
| 1   | Upload into Space (`contributionsOwnedBySpace` off) | 403          | 403                   | 403    | 403    | 403        | 403               |
| 2   | Upload into Space (on)                        | 201               | 201                   | 201    | 403    | 403        | 403               |
| 3   | Trash own upload (`…CanTrashOwnUploads` off)  | owner path        | 403                   | 403    | 403    | 403        | 403               |
| 4   | Trash own upload (on)                         | owner path        | 200                   | 200    | 403¹   | 403        | 403               |
| 5   | Trash someone else's upload (on)              | owner path        | 403                   | 403    | 403    | 403        | 403               |
| 6   | Trash a Space asset not uploaded via §4.1     | owner path        | 403                   | 403    | 403    | 403        | 403               |
| 7   | Permanently delete / empty trash on it         | owner path        | 403                   | 403    | 403    | 403        | 403               |
| 8   | Restore from trash                            | owner path        | 403                   | 403    | 403    | 403        | 403               |
| 9   | Change either setting or custodian            | 200               | 200                   | 403    | 403    | 403        | 403               |

"Owner path" means upstream's owner rights, unchanged.

¹ A member who uploaded as Editor and was later demoted to Viewer loses the grant. The grant is
evaluated at request time against the current role, never at upload time.

A member who leaves the Space or is removed loses every grant. Their uploads stay the custodian's,
and the `shared_space_contribution` rows are kept for attribution with `uploadedById` set to NULL on
user delete.

## 3. Scope

### 3.1 In scope

- Fork route `POST /shared-spaces/{id}/assets/upload` (multipart, same body as `POST /assets`).
- Fork route `POST /shared-spaces/{id}/assets/trash` (`{ assetIds }`). This is a narrow grant, not a
  widening of `Permission.AssetDelete`.
- The two Space settings and the custodian in the Space settings UI. They are shown to Owners only.
- The "Space-only account" toggle in the admin user edit modal.
- Web: an "Upload to this Space" action in the Space page, and "Move to trash" on a selection inside
  a Space where every asset selected is an own upload (mixed selections follow #1312's eventual
  answer; until then the action is hidden).
- Activity log entries: `AssetContribute` and `AssetContributionTrash`.

### 3.2 Withheld, and why

- **Widening `Permission.AssetDelete`.** Upstream call sites reached through it (bulk delete, duplicate
  resolve, trash empty) must stay owner-only. The grant lives only in the fork route.
- **Editing contributed assets.** Space Owner/Editor can already edit members' assets
  (`specs/2026-08-14-space-editor-asset-permissions-design.md`), and the custodian is a member. No
  change.
- **Changing ownership of existing assets.** No ownership transfer. Only new uploads through §4.1 are
  owned by the custodian.

### 3.3 Non-goals

- Mobile upload into a Space and mobile trash of own uploads. The first PR ships server and web only.
  Old and new apps keep working (§8).
- Space-only accounts on mobile beyond "backup refused by the server" (§6.3).

## 4. Architecture — server

### 4.1 Contribution upload

`GallerySpaceContributionController` (`server/src/gallery/controllers/`) mounts
`POST /shared-spaces/:id/assets/upload` with the same file interceptor as `AssetMediaController`.

1. **Before multer writes the file**, a guard resolves `(space, member, custodian)`. It refuses with
   403 unless `contributionsOwnedBySpace` is on and the actor's role is ≥ Editor. It then attaches an
   **acting `AuthDto`** for the custodian to the request. This is the same shape a shared-link upload
   uses (`auth.user` = the link creator). `getUploadFolder`, `getUploadFilename`, `requireQuota` and
   the storage template therefore all use the custodian: files land in the custodian's upload folder
   and count against the custodian's quota.
2. `AssetMediaService.uploadAsset(actingAuth, dto, file, sidecar)` is called unchanged.
3. On `CREATED`, in one transaction: insert into `shared_space_asset (spaceId, assetId,
   addedById = actor)` and `shared_space_contribution (spaceId, assetId, uploadedById = actor)`, then
   log `AssetContribute`.
4. **Duplicate oracle (security).** Upstream returns `{ status: DUPLICATE, id }` when the checksum
   matches any asset of `auth.user`. Under the custodian's identity that would reveal the id of a
   custodian asset the actor cannot read. The fork route therefore:
   - if the duplicate is already in this Space: returns `{ status: DUPLICATE, id }` (the actor can
     read it);
   - otherwise: returns `{ status: DUPLICATE }` **without** `id`, does **not** link the custodian's
     existing asset into the Space, and deletes the uploaded temp file.
   The same applies to `POST /shared-spaces/:id/assets/bulk-upload-check`, which the web uploader
   calls first. Response shape: the `id` field is optional, so an older client reads it as absent.
5. **Live photos.** `livePhotoVideoId` must reference an asset that is both owned by the custodian
   and uploaded by the actor into this Space. Otherwise 400, mirroring the shared-link branch of
   `uploadAsset`.
6. `AssetMediaService` gets **no** new logic. The fork controller owns steps 1 and 3–5, and the
   upstream file diff is zero (rule 5).

### 4.2 Trash own uploads

`POST /shared-spaces/:id/assets/trash` in the same controller.

- Requires that `contributorsCanTrashOwnUploads` is on, that the role is ≥ Editor (current role),
  and that every id has a `shared_space_contribution` row with `uploadedById = actor` and is still
  in `shared_space_asset` for this Space. Any id failing → 400 for the whole request, with no
  partial write.
- Calls the trash path upstream uses (`AssetService.deleteAll` with `force: false`) **as the
  custodian**, so the assets land in the custodian's trash and upstream's events, sync and audit run
  unchanged.
- Logs `AssetContributionTrash`.

### 4.3 Schema (fork tables, `migrations-gallery/`)

- `shared_space` gains `contributionsOwnedBySpace boolean NOT NULL DEFAULT false`,
  `contributorsCanTrashOwnUploads boolean NOT NULL DEFAULT false` and `custodianId uuid NULL`
  (FK → `user.id` ON DELETE SET NULL; NULL means `createdById`). `shared_space` is a fork table, so
  rule 1 holds. The new FK onto `user.id` is listed in `gallery-upstream-fks.json`.
- `shared_space_contribution (spaceId, assetId, uploadedById, createdAt)`, PK `(spaceId, assetId)`.
  FKs: space CASCADE, asset CASCADE, user SET NULL. Listed in `gallery-upstream-fks.json`.
- `user_space_only (userId PK, createdAt)`, FK user CASCADE.
- `down()` moves nothing back, because no upstream data changes. It drops the three objects. The
  assets stay the custodian's, which is the correct upstream meaning.
- `scripts/revert-to-immich.sql` drops the two tables and the three columns.

## 5. Architecture — web

- Space page: an "Upload" button, visible when `space.contributionsOwnedBySpace && role ≥ Editor`.
  It reuses the upload manager with a target endpoint override and shows a "photos will belong to
  {custodian}" hint the first time.
- Selection bar in a Space: "Move to trash". It is visible when the setting is on and the server
  marks every selected asset `canTrashAsContributor`, a new optional field on the Space asset
  response, read as absent → hidden.
- Space settings (Owner only): the two toggles and the custodian picker, with an explanation of
  ownership.
- Admin → Users → Edit: a "Space-only account" toggle with help text.
- Strings: `i18n/gallery/en.json` plus the nine maintained locales.

## 6. Space-only accounts

### 6.1 Server enforcement

For a user in `user_space_only`:

- `Permission.AssetUpload` for their own id is refused. This is a narrowing, so it lives inline next
  to the shared-link narrowing, as one fork call. The §4.1 route does not go through it, because it
  checks the custodian.
- Partner sharing: they cannot create partners, and nobody can add them as a partner.
- Albums: they cannot create albums. Being added to someone's album stays allowed, because it is the
  owner's choice.
- Library: their timeline, map, memories, people and search scopes resolve to "Spaces I am a member
  of" only, via the existing viewer-scope hooks with an empty owned set.
- Quota: forced to 0 while the flag is set, so their own uploads are refused even if a path is
  missed.

### 6.2 Web

The landing route redirects to `/spaces`. Photos, Explore, Map, Sharing → Partners, Library, Utilities
and Upload are hidden. Hiding is cosmetic; §6.1 is the enforcement.

### 6.3 Mobile (follow-up)

Backup uploads fail server-side (403). The app shows its normal upload error. A later mobile PR hides
backup for these users.

## 7. Security review checklist

- Every new gate is covered by an enumerating medium matrix (rule 7) over
  `{Owner-custodian, Owner, Editor, Viewer, non-member, admin non-member}` ×
  `{setting off, on}` × `{upload, trash own, trash other's, trash non-contribution, permanent delete,
  restore, change settings}`. It checks the database after each denied call (no asset row, no file,
  no contribution row, no trash flag), snapshots the grid, and is mutation-checked once with each
  gate removed.
- The duplicate oracle (§4.1.4) is tested with a custodian asset outside the Space and asserts there
  is no `id`, no link and no temp file left.
- No escalation through role change: demote Editor → Viewer between upload and trash → 403.
- No escalation through custodian change: an Owner sets the custodian to themselves, then an Editor
  uploads → owned by the new custodian; earlier uploads keep their owner.
- Shared-link sessions never reach the new routes (`auth.sharedLink` → 403).
- The acting `AuthDto` is created only inside the guard and never escapes the request. Its session
  has no elevated permission.
- The access oracle and RBAC oracle snapshots stay unchanged, because nothing is widened through
  `checkAccess`.

## 8. Version pairings

| Server       | Client                  | Behaviour                                                                                                     |
| ------------ | ----------------------- | ------------------------------------------------------------------------------------------------------------- |
| new          | new web                 | full feature                                                                                                  |
| new          | old Gallery app / stock Immich app | contributed assets look like the custodian's own assets to the custodian. Members see them as Space assets. No upload or trash action. |
| old          | new web                 | new Space fields absent → Upload and Trash hidden. Settings toggles hidden.                                   |
| stock Immich | any                     | assets are the custodian's ordinary assets. Fork tables are ignored and dropped by the revert script.        |

## 9. Edge cases

- Custodian quota full → 413 from upstream's `requireQuota`. The message tells the uploader the
  Space owner's storage is full.
- Custodian deleted (user delete) → `custodianId` set to NULL → falls back to `createdById` only if
  that user is still an Owner member. Otherwise uploads are refused (§2.1).
- Space deleted → contributions stay the custodian's assets (the `shared_space_asset` and
  `shared_space_contribution` rows cascade).
- Upload of a sidecar or XMP → follows upstream's sidecar handling under the custodian.
- Storage template → the custodian's template and storage label.

## 10. Test plan (slices)

1. Schema plus revert script plus FK registry, with the specs that guard them.
2. Guard and acting auth: unit specs, plus the medium matrix rows 1–2.
3. Duplicate oracle: medium.
4. Trash own uploads: medium matrix rows 3–8.
5. Settings and custodian: matrix row 9 plus the custodian edge cases.
6. Space-only accounts: medium, upload refused, scopes empty, partners and albums refused.
7. Web: component specs plus one Playwright flow (Editor uploads, then trashes; the custodian sees
   the photos in their library and trash).
8. i18n (ten files) and docs page `docs/docs/features/shared-spaces.md`.

## 11. Open questions for the maintainers

1. Two Space switches on top of Editor, or a dedicated `Contributor` role (§2)? A role is clearer in
   the UI. Switches keep `ROLE_HIERARCHY` untouched.
2. Is the custodian model (§2.1) acceptable, or should contributions always go to `createdById`?
3. Slicing: (a) contribution upload and trash, (b) Space-only accounts, (c) mobile. Three PRs?

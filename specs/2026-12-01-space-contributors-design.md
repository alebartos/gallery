# Space contributors: uploads owned by the Space, removable by their uploader, and Space-only accounts

- **Discussion:** [open-noodle/gallery#1369](https://github.com/open-noodle/gallery/discussions/1369)
  — "[Feature] Space contributors: upload and remove photos that belong to the Space owner"
- **Related:** #1215 (role model for clubs and families), #1312 (delete on mixed ownership), #631
  (club photographer use case)
- **Date:** 2026-12-01
- **Scope:** server (`server/`) + web (`web/`). Mobile is a follow-up (see §3.3).
- **Status:** draft. A server-side prototype of slice (a) lives on the author's fork branch
  `feat/space-contributors`, to validate the design; it changes as §11 is answered.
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
  meaningful only when the first setting is true). When true, a member with role ≥ Editor may move
  to trash an asset they uploaded into this Space through §4.1.
- `user_space_only.userId` (fork table, admin-only to set). The account has no personal library (§6).

### 2.1 Custodian

An asset has exactly one `ownerId`, and a Space can have several Owners. The custodian is the
Space's creator (`createdById`) **while they are an Owner member of it**. If the creator is demoted
or leaves, contribution uploads are refused with 409. They never fall back to another Owner. Assets
already contributed keep their owner. `createdById` cascades on user delete, so a Space never
outlives its creator's account.

A custodian picker (any Owner) is left out of the first slice: it is open question §11.2, and it
adds a column, a UI and a second fallback rule. It can be added later without a data migration.

### 2.2 Truth table

Every row is enforced on the server, through the fork routes of §4. "Own upload" means a row in
`shared_space_contribution` with `(spaceId, assetId, uploadedById = actor)`. Upstream's owner rights
(trash, restore, permanent delete through `/assets`) are unchanged and not part of this table: the
custodian keeps them on every contributed asset.

| #   | Operation (fork route)                                   | Owner (creator) | Owner (not creator) | Editor | Viewer | Non-member | Admin, non-member |
| --- | -------------------------------------------------------- | --------------- | ------------------- | ------ | ------ | ---------- | ----------------- |
| 1   | Upload or check (`contributionsOwnedBySpace` off)        | 403             | 403                 | 403    | 403    | 403        | 403               |
| 2   | Upload or check (on)                                      | 201             | 201                 | 201    | 403    | 403        | 403               |
| 2b  | Upload or check (on, creator no longer an Owner)          | n/a             | 409                 | 409    | 403    | 403        | 403               |
| 3   | Trash own upload (`…CanTrashOwnUploads` off)              | 403             | 403                 | 403    | 403    | 403        | 403               |
| 4   | Trash own upload (both on)                                | 204             | 204                 | 204    | 403¹   | 403        | 403               |
| 5   | Trash someone else's upload (both on)                     | 400             | 400                 | 400    | 403    | 403        | 403               |
| 6   | Trash a Space asset not uploaded via §4.1 (both on)       | 400             | 400                 | 400    | 403    | 403        | 403               |
| 7   | Trash own upload that is also in an album or other Space  | 400             | 400                 | 400    | 403    | 403        | 403               |
| 8   | Change either setting                                     | 200             | 200                 | 403    | 403    | 403        | 403               |
| 9   | Any route through a shared link                           | 403             | 403                 | 403    | 403    | 403        | 403               |

¹ A member who uploaded as Editor and was later demoted to Viewer loses the grant. The grant is
evaluated at request time against the current role, never at upload time.

A member who leaves the Space or is removed loses every grant. Their uploads stay the custodian's,
and the `shared_space_contribution` rows are kept for attribution with `uploadedById` set to NULL on
user delete.

Row 7 keeps a contributor from pulling a photo out of places the custodian has put it since the
upload. A trash request is all or nothing: one failing id refuses the whole request with no write.

### 2.3 The custodian's photos (`creatorPhotoAction`)

An owner-only choice, `none` by default, shown while uploads are on: a switch, and when it is on a
select between two behaviours of a contributor's delete button on **the custodian's own photos shown
in the Space**, placed directly or through an album of the custodian's linked to it. The two are
never on together.

- `removeFromAlbum`: the photo leaves every album of the custodian's linked to this Space (so it
  leaves the Space) and stays in the custodian's library. Run as the album owner, as
  `AlbumService.removeAssets` does. Photos placed directly in the Space keep upstream's
  "Remove from space" for Editors.
- `trash`: the photo moves to the custodian's trash, also out of their timeline, albums and other
  Spaces. It also lets the caller trash their own uploads without `contributorsCanTrashOwnUploads`.

Neither reaches a photo another member owns (400) or one in the locked folder, and both need a
custodian: with the creator no longer an Owner the requests answer 409. Routes:
`POST assets/space-contributions/:id/removable` and `.../remove-from-albums`, beside `trashable` and
`trash`. Migrations `1801700000000-AddSpaceTrashSpaceAssets` (a boolean, shipped first) and
`1801800000000-SpaceCreatorPhotoAction` (the choice, which carries a set boolean over as `trash`).
An older server lacks the field and the web hides the choice.

## 3. Scope

### 3.1 In scope

- Fork routes, all under `/assets` so upstream's `FileUploadInterceptor` serves them unchanged
  (it picks its multer handler from the controller's route):
  - `POST /assets/space-contributions/{id}` (multipart, same body as `POST /assets`);
  - `POST /assets/space-contributions/{id}/check` (same body as `POST /assets/bulk-upload-check`);
  - `POST /assets/space-contributions/{id}/trash` (`{ ids }`). This is a narrow grant, not a
    widening of `Permission.AssetDelete`.
  - `POST /assets/space-contributions/{id}/trashable` (`{ ids }` → `{ ids }`), the same rules as a
    read, so the web shows "Move to trash" only when it would succeed.
- The two Space settings in the Space settings UI. They are shown to Owners only.
- The "Space-only account" toggle in the admin user edit modal.
- Web: an "Upload to this Space" action in the Space page, and "Move to trash" on a selection inside
  a Space where every asset selected is an own upload (mixed selections follow #1312's eventual
  answer; until then the action is hidden).
- Activity log: the existing `asset_add` (upload) and `asset_remove` with `trashed: true` (trash)
  entries, so current clients render them without a new type.

### 3.2 Withheld, and why

- **Widening `Permission.AssetDelete`.** Upstream call sites reached through it (bulk delete, duplicate
  resolve, trash empty) must stay owner-only. The grant lives only in the fork route.
- **Editing contributed assets.** Space Owner/Editor can already edit members' assets
  (`specs/2026-08-14-space-editor-asset-permissions-design.md`), and the custodian is a member. No
  change.
- **Changing ownership of existing assets.** No ownership transfer. Only new uploads through §4.1 are
  owned by the custodian.
- **A custodian other than the creator** (§2.1).

### 3.3 Non-goals

- Mobile upload into a Space and mobile trash of own uploads. The first PR ships server and web only.
  Old and new apps keep working (§8).
- Space-only accounts on mobile beyond "backup refused by the server" (§6.3).

## 4. Architecture — server

All of it is fork code: `GallerySpaceContributionController` and `SpaceContributionUploadGuard`
(`server/src/gallery/controllers/space-contribution.controller.ts`), `GallerySpaceContributionService`
(`server/src/gallery/services/`), four queries on `SharedSpaceRepository` and the two settings in
`SharedSpaceService.update`. No upstream file changes.

### 4.1 Contribution upload

1. `@Authenticated({ permission: Permission.AssetUpload })`, without `sharedLink`: an API key needs
   the same permission as for an ordinary upload.
2. **Before multer writes the file**, `SpaceContributionUploadGuard` (a route guard, so it runs after
   the global `AuthGuard` and before every interceptor) checks rows 1, 2, 2b and 9 of §2.2. It then
   swaps `request.user` for an **acting `AuthDto`** of the custodian and keeps the caller in
   `request.spaceContributor`. The acting identity carries the custodian's id, name, email and quota,
   `isAdmin: false`, and no session, API key or shared link. `getUploadFolder`, `getUploadFilename`,
   `canUploadFile`, `requireQuota` and the storage template therefore all use the custodian: files
   land in the custodian's upload folder and count against the custodian's quota. A refused request
   never reaches multer, so no file is written.
3. Upstream's `AssetUploadInterceptor` (the `x-immich-checksum` early-duplicate shortcut) is **not**
   mounted: under the acting identity it would return the id of any custodian asset.
4. The service validates the body, and on failure deletes the uploaded files the way upstream does:
   - `visibility` must be `timeline` or `hidden` (the motion part of a live photo). Archive and
     Locked are the custodian's own choices;
   - `livePhotoVideoId` must be a `shared_space_contribution` row of this actor in this Space, not
     merely an asset the custodian owns;
   - `isFavorite` is forced to false: it would write the custodian's favorite.
5. `AssetMediaService.uploadAsset(actingAuth, dto, file, sidecar)` runs unchanged. The service
   extends `AssetMediaService` (which registers no job or event handler) to call it.
6. On `CREATED`, one transaction inserts `shared_space_contribution (spaceId, assetId, uploadedById =
   actor)` and, for a timeline asset, `shared_space_asset (spaceId, assetId, addedById = actor)`. A
   hidden motion part gets only the contribution row. Then `lastActivityAt`, the `asset_add` activity
   entry and the face-match job, as `SharedSpaceService.addAssets` does.
7. **Duplicates (security).** Upstream returns `{ status: DUPLICATE, id }` when the checksum matches
   any asset of `auth.user`, which here is the custodian. The fork route returns the `id` only when
   that asset is already in this Space. Otherwise it returns `{ status: DUPLICATE }` without `id`
   (`SpaceContributionUploadResponseDto`, where `id` is optional) and links nothing.
   `.../check` reports a duplicate only for assets already in this Space; anything else is `accept`.
   **Residual leak:** a contributor who holds a file can still learn that the custodian has the same
   file outside the Space, because the upload answers "duplicate" without an id. Hiding that would
   mean storing a second copy, which the `(ownerId, checksum)` unique index forbids. It needs the
   file itself, not only a guessed id. See §11.4.

### 4.2 Trash own uploads

`POST /assets/space-contributions/:id/trash`, `@Authenticated({ permission: Permission.AssetDelete })`.

- Requires both settings on and role ≥ Editor (current role).
- Every id must be an own upload (`shared_space_contribution.uploadedById = actor`), still owned by
  the custodian, not trashed, still in `shared_space_asset` for this Space, and in no album
  (`album_asset`, `album_space_asset`) and no other Space. Any id failing → 400 for the whole
  request, with no write.
- Runs the two steps of `AssetService.deleteAll` with `force: false`, **as the custodian**: the assets
  land in the custodian's trash, and `AssetTrashAll` carries the custodian as `userId`, so upstream's
  sync, websocket and audit listeners run unchanged.
- Logs `asset_remove` with `{ count, trashed: true }`.

### 4.3 Schema (fork tables, `migrations-gallery/1801500000000-AddSpaceContributions`)

- `shared_space` gains `contributionsOwnedBySpace boolean NOT NULL DEFAULT false` and
  `contributorsCanTrashOwnUploads boolean NOT NULL DEFAULT false`. `shared_space` is a fork table,
  so rule 1 holds.
- `shared_space_contribution (spaceId, assetId, uploadedById, createdAt)`, PK `(spaceId, assetId)`.
  FKs: space CASCADE, asset CASCADE, user SET NULL. The two FKs onto upstream keys are listed in
  `gallery-upstream-fks.json`.
- `user_space_only (userId PK, createdAt)`, FK user CASCADE (slice b).
- `down()` moves nothing back, because no upstream data changes. The assets stay the custodian's,
  which is the correct upstream meaning.
- `scripts/revert-to-immich.sql` drops `shared_space_contribution`; the columns go with
  `shared_space`.

## 5. Architecture — web

All new code is under `web/src/lib/gallery/` (`spaces/space-contributions.ts`, `spaces/upload-target.ts`,
`spaces/TrashOwnUploadsAction.svelte`, `components/spaces/space-contribution-settings.svelte`,
`admin/SpaceOnlySetting.svelte`). Upstream files get one parameter or one line each.

- Space shell app bar: an "Upload to space" button, visible when `space.contributionsOwnedBySpace`
  and the caller's role is Editor or Owner. It opens upstream's file picker; `file-uploader.ts` takes
  an optional `spaceId` and asks `uploadTarget(spaceId)` for the upload path and the duplicate check.
  When the uploads finish it emits `SpaceAddAssets`, so the Space page refreshes as after "Add photos".
  The first upload into a Space asks for confirmation, naming the custodian whose library and quota
  the photos go to (remembered per Space in the browser).
- Selection bar in a Space: "Move to trash", when both settings are on and the caller is Editor or
  Owner (`SelectionToolbar`'s `space.canTrashOwnUploads`). The button appears only when
  `POST /assets/space-contributions/{id}/trashable` returns every selected id, so mixed selections
  never show it. The Space asset response stays unchanged. The trash route checks again.
- Members page (Owner only): the two switches, with an explanation of ownership. Hidden when the
  server does not send the fields.
- Admin → Users → Edit: a "Space-only account" switch, saved on toggle through its own route,
  hidden for admins and when the server answers 404.
- Strings: `i18n/gallery/en.json` plus the nine maintained locales.

## 6. Space-only accounts

### 6.1 Server enforcement

Fork table `user_space_only (userId PK, createdAt)`, set by an admin through
`GET|PUT /admin/users/{id}/space-only`; a user reads their own mark at `GET /users/me/space-only`.
An admin account cannot be space-only (400).

For a user in `user_space_only`:

- `Permission.AssetUpload` for their own id is refused. This is a narrowing, so it lives inline in
  `checkAccess` as one fork call (`access.sharedSpace.isSpaceOnly`). The §4.1 route is unaffected,
  because the upload runs as the custodian.
- Quota is **not** touched: `user.quotaSizeInBytes` is upstream's column (rule 1), and forcing it
  to 0 would lose the admin's value when the flag is cleared.
- Nothing already in the library is deleted or hidden when the flag is set.

Withheld from the first slice, because with no way to add photos of their own the account has
nothing to share: refusing partner sharing and album creation, and narrowing timeline, map, memories,
people and search to Spaces. They can be added later behind the same flag.

### 6.2 Web

The `(user)` layout loads `GET /users/me/space-only` once per signed-in user (`spaceOnlyManager`).
For a space-only account the Photos route redirects to `/spaces`, the sidebar is a fork
`SpaceOnlySidebar` (Spaces only), and the navigation bar has no upload button. Hiding is cosmetic;
§6.1 is the enforcement. An older server (404) reads as not space-only.

### 6.3 Mobile (follow-up)

Backup uploads fail server-side (400, no `asset.upload` access). The app shows its normal upload
error. A later mobile PR hides backup for these users.

## 7. Security review checklist

- Every new gate is covered by an enumerating medium matrix (rule 7) over
  `{Owner-creator, Owner, Editor, Viewer, non-member, admin non-member}` ×
  `{both off, upload on, both on}` × `{creator Owner, creator demoted}` × `{upload, check, trash own,
  trash other's, trash non-contribution, trash own in album}`, with expectations from §2.2. It checks the database after each denied call (no asset row, no file,
  no contribution row, no trash flag), snapshots the grid, and is mutation-checked once with each
  gate removed.
- The duplicate rule (§4.1.7) is tested with a custodian asset outside the Space and asserts there
  is no `id`, no link and no temp file left.
- No escalation through role change: demote Editor → Viewer between upload and trash → 403.
- No escalation through the creator's role: creator demoted → uploads 409, nothing written.
- No escalation through live photos: `livePhotoVideoId` of a custodian asset that is not the actor's
  own upload → 400, files deleted.
- An API key without `asset.upload` / `asset.delete` cannot reach the routes (route permission).
- The `x-immich-checksum` shortcut is not mounted on the upload route (§4.1.3).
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
- Creator demoted or gone from the Space → uploads refused with 409 (§2.1). Creator account deleted →
  the Space cascades away with it, as today.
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
2. The first slice makes the creator the custodian (§2.1). Is a custodian picker (any Owner) wanted,
   or is the creator enough?
3. Slicing: (a) contribution upload and trash, (b) Space-only accounts, (c) mobile. Three PRs?
4. Is the residual duplicate signal of §4.1.7 acceptable for an opt-in Owner setting?
5. Route placement: the routes live under `/assets/space-contributions/{id}` so upstream's
   `FileUploadInterceptor` serves them without an upstream change. Would you rather have
   `/shared-spaces/{id}/assets/upload` and one registration line in the interceptor?

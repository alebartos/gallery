<p align="center">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../design/gallery-logo-stacked-dark.svg">
  <img src="../design/gallery-logo-stacked-light.svg" width="300" alt="Noodle Gallery logo">
</picture>
</p>

<h3 align="center">Noodle Gallery + Space contributors</h3>

Let a photographer upload to and delete from your Shared Space, while the photos stay **yours**.

This is an unofficial fork of [Noodle Gallery](https://github.com/open-noodle/gallery), which is itself a fork of [Immich](https://github.com/immich-app/immich). It adds the features below and follows Gallery's releases. For everything else, read the [Gallery README](../README.md).

> [!WARNING]
> This is a prototype. The feature is [proposed upstream](https://github.com/open-noodle/gallery/discussions/1369) and has not been reviewed or accepted there. Back up your database before you try it.

## What this fork adds

All of it is off by default and enforced on the server.

| Feature | What it does | Who turns it on |
| :-- | :-- | :-- |
| **Members can upload into this space** | Editors upload straight into the Space. The photos belong to the Space creator and use the creator's storage and quota. | Space Owner |
| **Uploaders can trash their photos** | Editors can move photos they uploaded there to the creator's trash, unless the photo is also in an album or another Space. | Space Owner |
| **Uploaders can delete the creator's photos** | Sets what an uploader's delete button does to the creator's own photos in the Space: **Remove from album** keeps them in the creator's library, **Move to trash** does not. | Space Owner |
| **Space-only account** | An account with no library of its own. It uploads only into Spaces that allow it, and its web menu shows only Spaces. Photos already in its library are kept. | Server admin |

### How it differs from Noodle Gallery

| | Noodle Gallery | This fork, switches on |
| :-- | :-- | :-- |
| Who owns an Editor's photos | The Editor | The Space creator |
| Who can trash them | Only their owner | The Space creator, and the Editor who uploaded them |
| Account without a personal library | No | Yes |

### Safety rules

- Contributors can never delete permanently, and these features never trash photos that belong to another member.
- Permissions are checked on every request: an Editor demoted to Viewer, or removed from the Space, loses them at once. Uploaded photos stay with the creator.
- If the creator is no longer an Owner of the Space, contributor uploads and deletes are refused.
- The "does this photo already exist" check does not return the id of a photo outside the Space. An uploader can still learn that a duplicate exists.

The full permission table and security notes are in the [design document](https://github.com/alebartos/gallery/blob/feat/space-contributors/specs/2026-12-01-space-contributors-design.md).

### Limits

- Web and server only. The mobile apps have no Space upload or trash action for contributors, and do not hide backup for Space-only accounts: the server refuses those uploads.
- Only the Space creator can own contributed photos.
- The server image is built for `linux/amd64` only.

## Try it

Start from a working [Gallery install](https://opennoodle.de/install) and back up the database:

```bash
docker exec -t immich_postgres pg_dumpall -c -U postgres | gzip > gallery-db-backup-$(date +%Y%m%d).sql.gz
```

Change the two images in `docker-compose.yml`:

```yaml
services:
  immich-server:
    image: ghcr.io/alebartos/gallery-server:contrib
  immich-machine-learning:
    image: ghcr.io/alebartos/gallery-ml:contrib
```

Then restart:

```bash
docker compose pull
docker compose up -d
```

To go back, restore the two original images and your database backup.

### Set up a photographer

1. An admin creates the user and turns on **Space-only account** in the user's edit window.
2. Create a Space and add the user as **Editor**.
3. On the Space's members page, turn on **Members can upload into this space**, then the delete options you want.
4. The photographer opens the Space and uses **Upload to space**.

## Releases and branches

A [nightly workflow](contrib/README.md) checks for a new Gallery release, rebases the feature onto it, runs server checks and publishes the images. A conflict or a failed check publishes nothing.

| Image tag | Content |
| :-- | :-- |
| `gallery-server:contrib` | Latest build |
| `gallery-server:<gallery tag>-contrib` | Build for one Gallery release, such as `v5.11.1-contrib` |
| `gallery-ml:contrib` | Unmodified copy of the matching Gallery ML image |

| Branch | Content |
| :-- | :-- |
| [`feat/space-contributors`](https://github.com/alebartos/gallery/tree/feat/space-contributors) | The feature and its design document |
| [`contrib/release`](https://github.com/alebartos/gallery/tree/contrib/release) | The feature on the latest Gallery release; source of the images |
| `main` | Gallery plus the release workflow and this page |

## Credits

Built on [Noodle Gallery](https://github.com/open-noodle/gallery) and [Immich](https://github.com/immich-app/immich), under the same [AGPL v3 license](../LICENSE). The feature was developed with AI assistance (Claude).

Please do not report problems with the features above to Gallery or Immich.

# Contrib release (alebartos fork only)

`contrib/release` holds the space-contributors feature (`feat/space-contributors`) rebased onto the latest Gallery
release. `.github/workflows/contrib-release.yml` checks open-noodle/gallery nightly; on a new release tag it rebases
`contrib/release` onto it, regenerates OpenAPI, the SDK and the SQL query files, runs the server checks, and publishes
`ghcr.io/alebartos/gallery-server:<tag>-contrib` (and `:contrib`) with a `contrib-<tag>` release.

The rebase resolves generated files, registered lists, and the known web/media changes in
`resolve-known-conflicts.py`. Any other conflict or a failing check publishes nothing and fails the run (GitHub
emails the failure). Resolve an unhandled conflict by rebasing `contrib/release` by hand, then run the workflow
with `force`.

It also mirrors upstream's `ghcr.io/open-noodle/gallery-ml:<tag>` as `ghcr.io/alebartos/gallery-ml:contrib`, so a
Watchtower following `:contrib` on both containers always moves server and ML together.

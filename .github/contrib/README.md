# Contrib release (alebartos fork only)

`contrib/release` holds the space-contributors feature (`feat/space-contributors`) rebased onto the latest Gallery
release. `.github/workflows/contrib-release.yml` checks open-noodle/gallery nightly; on a new release tag it rebases
`contrib/release` onto it, regenerates OpenAPI, the SDK and the SQL query files, runs the server checks, and publishes
`ghcr.io/alebartos/gallery-server:<tag>-contrib` (and `:contrib`) with a `contrib-<tag>` release.

A conflict outside generated and list files, or a failing check, publishes nothing and fails the run (GitHub emails
the failure). Resolve it by rebasing `contrib/release` by hand, then run the workflow with `force`.

Use the image with upstream's `ghcr.io/open-noodle/gallery-ml:<tag>`.

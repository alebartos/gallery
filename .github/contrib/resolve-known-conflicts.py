#!/usr/bin/env python3
"""Reapply known contributor changes to release files with exact-anchor checks."""

from pathlib import Path
import sys


def replace_once(text: str, old: str, new: str, path: str) -> str:
    count = text.count(old)
    if count != 1:
        raise ValueError(f"{path}: expected one occurrence of {old!r}, found {count}")
    return text.replace(old, new)


def replace_count(text: str, old: str, new: str, expected: int, path: str) -> str:
    count = text.count(old)
    if count != expected:
        raise ValueError(f"{path}: expected {expected} occurrences of {old!r}, found {count}")
    return text.replace(old, new)


def resolve_toolbar(path: Path) -> None:
    text = path.read_text()
    text = replace_once(
        text,
        "  import type { OnArchive, OnFavorite } from '#lib/gallery/actions/on-archive.ts';\n",
        "  import type { OnArchive, OnFavorite } from '#lib/gallery/actions/on-archive.ts';\n"
        "  import TrashOwnUploadsAction from '#lib/gallery/spaces/TrashOwnUploadsAction.svelte';\n",
        str(path),
    )
    text = replace_once(
        text,
        "    space?: { id: string; canWrite: boolean; members?: SharedSpaceMemberResponseDto[] };\n",
        "    space?: {\n"
        "      id: string;\n"
        "      canWrite: boolean;\n"
        "      members?: SharedSpaceMemberResponseDto[];\n"
        "      canTrashOwnUploads?: boolean;\n"
        "    };\n",
        str(path),
    )
    text = replace_once(
        text,
        "      <RemoveFromSpaceAction spaceId={space.id} {onRemove} />\n"
        "    {/if}\n"
        "    <ButtonContextMenu",
        "      <RemoveFromSpaceAction spaceId={space.id} {onRemove} />\n"
        "    {/if}\n"
        "    {#if space?.canTrashOwnUploads}\n"
        "      <TrashOwnUploadsAction spaceId={space.id} onTrash={onAssetDelete} />\n"
        "    {/if}\n"
        "    <ButtonContextMenu",
        str(path),
    )
    path.write_text(text)


def resolve_uploader(path: Path) -> None:
    text = path.read_text()
    text = replace_once(
        text,
        "import { authManager } from '#lib/managers/auth-manager.svelte.ts';\n",
        "import { uploadTarget } from '#lib/gallery/spaces/upload-target.ts';\n"
        "import { authManager } from '#lib/managers/auth-manager.svelte.ts';\n",
        str(path),
    )
    text = replace_once(
        text,
        "import { checkBulkUploadMutation } from '#lib/queries/asset.query.ts';\n",
        "",
        str(path),
    )
    text = replace_once(
        text,
        "type FileUploadParam = { multiple?: boolean; albumId?: string };\n",
        "type FileUploadParam = { multiple?: boolean; albumId?: string; spaceId?: string };\n",
        str(path),
    )
    text = replace_once(
        text,
        "  const { albumId, multiple = true } = options;\n",
        "  const { albumId, spaceId, multiple = true } = options;\n",
        str(path),
    )
    text = replace_once(
        text,
        "  return fileUploadHandler({ files, albumId });\n",
        "  return fileUploadHandler({ files, albumId, spaceId });\n",
        str(path),
    )
    text = replace_once(
        text,
        "  files,\n  albumId,\n  isLockedAssets = false,\n",
        "  files,\n  albumId,\n  spaceId,\n  isLockedAssets = false,\n",
        str(path),
    )
    text = replace_once(
        text,
        "        uploadExecutionQueue.addTask(() => fileUploader({ deviceAssetId, assetFile: file, albumId, isLockedAssets })),\n",
        "        uploadExecutionQueue.addTask(() =>\n"
        "          fileUploader({ deviceAssetId, assetFile: file, albumId, spaceId, isLockedAssets }),\n"
        "        ),\n",
        str(path),
    )
    text = replace_once(
        text,
        "  albumId?: string;\n  replaceAssetId?: string;\n",
        "  albumId?: string;\n"
        "  /** Gallery: upload into this space as a contributor (src/lib/gallery/spaces/upload-target.ts). */\n"
        "  spaceId?: string;\n"
        "  replaceAssetId?: string;\n",
        str(path),
    )
    text = replace_once(
        text,
        "  albumId,\n  isLockedAssets = false,\n}: FileUploaderParams",
        "  albumId,\n  spaceId,\n  isLockedAssets = false,\n}: FileUploaderParams",
        str(path),
    )
    text = replace_once(
        text,
        "  const wasInitiallyLoggedIn = !!authManager.authenticated;\n\n  uploadAssetsStore.markStarted(deviceAssetId);\n",
        "  const wasInitiallyLoggedIn = !!authManager.authenticated;\n"
        "  const target = uploadTarget(spaceId);\n\n"
        "  uploadAssetsStore.markStarted(deviceAssetId);\n",
        str(path),
    )
    text = replace_once(
        text,
        "      const onError = (error: unknown) => console.error(`Error calculating sha1 file=${assetFile.name})`, error);\n"
        "      const checksum = await hashFile(assetFile).catch(onError);\n"
        "      const response = checksum\n"
        "        ? await executeMutation(\n"
        "            checkBulkUploadMutation,\n"
        "            [{ assetBulkUploadCheckDto: { assets: [{ id: assetFile.name, checksum }] } }],\n"
        "            { onError },\n"
        "          )\n"
        "        : undefined;\n"
        "      const checkUploadResult = response?.results[0];\n",
        "      const onError = (error: unknown) => console.error(`Error calculating sha1 file=${assetFile.name})`, error);\n"
        "      const checksum = await hashFile(assetFile).catch(onError);\n"
        "      const response = checksum\n"
        "        ? await target.check({ assets: [{ id: assetFile.name, checksum }] }).catch((error) => {\n"
        "            onError(error);\n"
        "            return undefined;\n"
        "          })\n"
        "        : undefined;\n"
        "      const checkUploadResult = response?.results[0];\n",
        str(path),
    )
    text = replace_once(
        text,
        "        url: getBaseUrl() + '/assets' + (queryParams ? `?${queryParams}` : ''),\n",
        "        url: getBaseUrl() + target.path + (queryParams ? `?${queryParams}` : ''),\n",
        str(path),
    )
    path.write_text(text)


def resolve_media_spec(path: Path) -> None:
    text = path.read_text()
    text = replace_count(
        text,
        "inputOptions: ['-skip_frame', 'nointra', '-sws_flags', 'accurate_rnd+full_chroma_int'],",
        "inputOptions: [\n"
        "            '-skip_frame',\n"
        "            'nointra',\n"
        "            '-apply_cropping',\n"
        "            'codec',\n"
        "            '-sws_flags',\n"
        "            'accurate_rnd+full_chroma_int',\n"
        "          ],",
        2,
        str(path),
    )
    path.write_text(text)


def main() -> None:
    handlers = {
        "web/src/lib/components/timeline/SelectionToolbar.svelte": resolve_toolbar,
        "web/src/lib/utils/file-uploader.ts": resolve_uploader,
        "server/src/services/media.service.spec.ts": resolve_media_spec,
    }
    for name in sys.argv[1:]:
        handler = handlers.get(name)
        if handler is None:
            raise ValueError(f"unsupported conflict path: {name}")
        handler(Path(name))


if __name__ == "__main__":
    main()

import { getMySpaceOnly } from '@immich/sdk';

/**
Whether the signed-in account is space-only (specs/2026-12-01-space-contributors-design.md §6): no library of its own,
so the web lands on Spaces and hides the library surfaces. Cosmetic; the server refuses the uploads. An older server
(404) reads as not space-only.
*/
class SpaceOnlyManager {
  spaceOnly = $state(false);
  #userId?: string;

  async load(userId: string): Promise<boolean> {
    if (this.#userId !== userId) {
      this.#userId = userId;
      this.spaceOnly = await getMySpaceOnly()
        .then(({ spaceOnly }) => spaceOnly)
        .catch(() => false);
    }
    return this.spaceOnly;
  }
}

export const spaceOnlyManager = new SpaceOnlyManager();

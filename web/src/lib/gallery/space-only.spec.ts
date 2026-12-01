import { spaceOnlyManager } from '#lib/gallery/space-only.svelte.ts';
import { getMySpaceOnly } from '@immich/sdk';

vi.mock('@immich/sdk', async (orig) => ({
  ...(await orig<typeof import('@immich/sdk')>()),
  getMySpaceOnly: vi.fn(),
}));

describe('spaceOnlyManager', () => {
  it('asks once per user and reads an older server as not space-only', async () => {
    vi.mocked(getMySpaceOnly).mockResolvedValue({ spaceOnly: true });
    expect(await spaceOnlyManager.load('user-1')).toBe(true);
    expect(await spaceOnlyManager.load('user-1')).toBe(true);
    expect(getMySpaceOnly).toHaveBeenCalledTimes(1);

    vi.mocked(getMySpaceOnly).mockRejectedValue(new Error('404'));
    expect(await spaceOnlyManager.load('user-2')).toBe(false);
    expect(spaceOnlyManager.spaceOnly).toBe(false);
  });
});

import { useWalletActions } from '@/wdk/hooks/useWalletActions';
import { renderHook } from '@testing-library/react-native';
import { useAddresses, useWalletManager } from '@tetherto/wdk-react-native-core';

// NOTE: these three paths are resolved relative to THIS test file and must point
// at the same modules the hook imports. Adjust them together with the import above.
jest.mock('@tetherto/wdk-react-native-core', () => ({
  useWalletManager: jest.fn(),
  useAddresses: jest.fn(),
}));
jest.mock('@/wdk/walletIdentity', () => ({ DEFAULT_WALLET_ID: 'test-wallet' }));
jest.mock('@/wdk/networks', () => ({
  NETWORKS: [{ network: 'ethereum' }, { network: 'bitcoin' }],
}));

const WALLET_ID = 'test-wallet';
const MNEMONIC = 'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about';
const ALREADY_EXISTS = "A wallet with the ID 'primary' already exists";

describe('useWalletActions', () => {
  let wm: {
    generateMnemonic: jest.Mock;
    restoreWallet: jest.Mock;
    deleteWallet: jest.Mock;
    unlock: jest.Mock;
    lock: jest.Mock;
    getMnemonic: jest.Mock;
    activeWalletId: string | null;
    status: string;
  };
  let loadAddresses: jest.Mock;

  const setup = async () => {
    const { result } = await renderHook(() => useWalletActions());
    return result.current;
  };

  beforeEach(() => {
    wm = {
      generateMnemonic: jest.fn().mockResolvedValue(MNEMONIC),
      restoreWallet: jest.fn().mockResolvedValue(undefined),
      deleteWallet: jest.fn().mockResolvedValue(undefined),
      unlock: jest.fn().mockResolvedValue(undefined),
      lock: jest.fn().mockResolvedValue(undefined),
      getMnemonic: jest.fn().mockResolvedValue(MNEMONIC),
      activeWalletId: WALLET_ID,
      status: 'unlocked',
    };
    loadAddresses = jest.fn();
    (useWalletManager as unknown as jest.Mock).mockReturnValue(wm);
    (useAddresses as unknown as jest.Mock).mockReturnValue({ loadAddresses });
  });

  afterEach(() => jest.clearAllMocks());

  describe('generateSeed', () => {
    it('defaults to 12 words', async () => {
      const actions = await setup();
      await expect(actions.generateSeed()).resolves.toBe(MNEMONIC);
      expect(wm.generateMnemonic).toHaveBeenCalledWith(12);
    });

    it('supports 24 words', async () => {
      const actions = await setup();
      await actions.generateSeed(24);
      expect(wm.generateMnemonic).toHaveBeenCalledWith(24);
    });

    it('propagates failures', async () => {
      wm.generateMnemonic.mockRejectedValue(new Error('worklet not ready'));
      const actions = await setup();
      await expect(actions.generateSeed()).rejects.toThrow('worklet not ready');
    });
  });

  describe('importWallet', () => {
    it('trims the mnemonic, restores, then unlocks', async () => {
      const actions = await setup();
      await actions.importWallet(`  ${MNEMONIC}\n`);

      expect(wm.restoreWallet).toHaveBeenCalledTimes(1);
      expect(wm.restoreWallet).toHaveBeenCalledWith(MNEMONIC, WALLET_ID);
      expect(wm.deleteWallet).not.toHaveBeenCalled();
      expect(wm.unlock).toHaveBeenCalledWith(WALLET_ID);
      expect(wm.restoreWallet.mock.invocationCallOrder[0]).toBeLessThan(
        wm.unlock.mock.invocationCallOrder[0],
      );
    });

    describe('stale wallet self-heal (iOS keychain survives reinstall)', () => {
      it('deletes the stale wallet and retries once when it already exists', async () => {
        wm.restoreWallet
          .mockRejectedValueOnce(new Error(ALREADY_EXISTS))
          .mockResolvedValueOnce(undefined);
        const actions = await setup();

        await actions.importWallet(MNEMONIC);

        expect(wm.deleteWallet).toHaveBeenCalledTimes(1);
        expect(wm.deleteWallet).toHaveBeenCalledWith(WALLET_ID);
        expect(wm.restoreWallet).toHaveBeenCalledTimes(2);
        expect(wm.restoreWallet).toHaveBeenLastCalledWith(MNEMONIC, WALLET_ID);
        expect(wm.unlock).toHaveBeenCalledTimes(1);

        const [firstRestore, secondRestore] = wm.restoreWallet.mock.invocationCallOrder;
        const [del] = wm.deleteWallet.mock.invocationCallOrder;
        const [unlock] = wm.unlock.mock.invocationCallOrder;
        expect(firstRestore).toBeLessThan(del);
        expect(del).toBeLessThan(secondRestore);
        expect(secondRestore).toBeLessThan(unlock);
      });

      it('matches "already exists" case-insensitively', async () => {
        wm.restoreWallet
          .mockRejectedValueOnce(new Error('Wallet ALREADY EXISTS'))
          .mockResolvedValueOnce(undefined);
        const actions = await setup();
        await actions.importWallet(MNEMONIC);
        expect(wm.deleteWallet).toHaveBeenCalledTimes(1);
      });

      it('retries only once, then surfaces the error without unlocking', async () => {
        wm.restoreWallet.mockRejectedValue(new Error(ALREADY_EXISTS));
        const actions = await setup();

        await expect(actions.importWallet(MNEMONIC)).rejects.toThrow('already exists');

        expect(wm.deleteWallet).toHaveBeenCalledTimes(1);
        expect(wm.restoreWallet).toHaveBeenCalledTimes(2);
        expect(wm.unlock).not.toHaveBeenCalled();
      });

      it('does not retry when deleting the stale wallet fails', async () => {
        wm.restoreWallet.mockRejectedValue(new Error(ALREADY_EXISTS));
        wm.deleteWallet.mockRejectedValue(new Error('delete failed'));
        const actions = await setup();

        await expect(actions.importWallet(MNEMONIC)).rejects.toThrow('delete failed');

        expect(wm.restoreWallet).toHaveBeenCalledTimes(1);
        expect(wm.unlock).not.toHaveBeenCalled();
      });
    });

    describe('unrelated failures', () => {
      it('rethrows without deleting or retrying', async () => {
        wm.restoreWallet.mockRejectedValue(new Error('Invalid mnemonic'));
        const actions = await setup();

        await expect(actions.importWallet('bad words')).rejects.toThrow('Invalid mnemonic');

        expect(wm.deleteWallet).not.toHaveBeenCalled();
        expect(wm.restoreWallet).toHaveBeenCalledTimes(1);
        expect(wm.unlock).not.toHaveBeenCalled();
      });

      it.each([
        ['an error without a message', {}],
        ['undefined', undefined],
      ])('rethrows %s as-is', async (_label, thrown) => {
        wm.restoreWallet.mockRejectedValue(thrown);
        const actions = await setup();

        await expect(actions.importWallet(MNEMONIC)).rejects.toBe(thrown);

        expect(wm.deleteWallet).not.toHaveBeenCalled();
        expect(wm.restoreWallet).toHaveBeenCalledTimes(1);
      });

      it('propagates an unlock failure after a successful restore', async () => {
        wm.unlock.mockRejectedValue(new Error('biometrics cancelled'));
        const actions = await setup();
        await expect(actions.importWallet(MNEMONIC)).rejects.toThrow('biometrics cancelled');
        expect(wm.restoreWallet).toHaveBeenCalledTimes(1);
      });
    });
  });

  describe('unlock', () => {
    it('unlocks the default wallet', async () => {
      const actions = await setup();
      await actions.unlock();
      expect(wm.unlock).toHaveBeenCalledWith(WALLET_ID);
    });

    it('propagates failures', async () => {
      wm.unlock.mockRejectedValue(new Error('denied'));
      const actions = await setup();
      await expect(actions.unlock()).rejects.toThrow('denied');
    });
  });

  describe('lock', () => {
    it('returns the lock promise so callers can await it', async () => {
      let release!: () => void;
      wm.lock.mockReturnValue(new Promise<void>((resolve) => (release = resolve)));
      const actions = await setup();

      let settled = false;
      const pending = actions.lock().then(() => {
        settled = true;
      });

      await Promise.resolve();
      expect(settled).toBe(false); // still waiting on wm.lock()

      release();
      await pending;
      expect(settled).toBe(true);
    });

    it('propagates failures', async () => {
      wm.lock.mockRejectedValue(new Error('busy'));
      const actions = await setup();
      await expect(actions.lock()).rejects.toThrow('busy');
    });
  });

  describe('getMnemonic', () => {
    it('reads the mnemonic for the default wallet', async () => {
      const actions = await setup();
      await expect(actions.getMnemonic()).resolves.toBe(MNEMONIC);
      expect(wm.getMnemonic).toHaveBeenCalledWith(WALLET_ID);
    });

    it('returns null when there is no mnemonic', async () => {
      wm.getMnemonic.mockResolvedValue(null);
      const actions = await setup();
      await expect(actions.getMnemonic()).resolves.toBeNull();
    });
  });

  describe('getAllAccountAddresses', () => {
    it('loads the account across every configured network', async () => {
      loadAddresses.mockResolvedValue([]);
      const actions = await setup();
      await actions.getAllAccountAddresses(2);
      expect(loadAddresses).toHaveBeenCalledWith([2], ['ethereum', 'bitcoin']);
    });

    it('returns only network and address for each successful result', async () => {
      loadAddresses.mockResolvedValue([
        { success: true, network: 'ethereum', address: '0xabc', accountIndex: 0 },
        { success: true, network: 'bitcoin', address: 'bc1qxyz', accountIndex: 0 },
      ]);
      const actions = await setup();
      await expect(actions.getAllAccountAddresses(0)).resolves.toEqual([
        { network: 'ethereum', address: '0xabc' },
        { network: 'bitcoin', address: 'bc1qxyz' },
      ]);
    });

    it('returns an empty list when nothing is loaded', async () => {
      loadAddresses.mockResolvedValue([]);
      const actions = await setup();
      await expect(actions.getAllAccountAddresses(0)).resolves.toEqual([]);
    });

    it('throws with the network and reason when an address fails to load', async () => {
      loadAddresses.mockResolvedValue([
        { success: true, network: 'ethereum', address: '0xabc' },
        { success: false, network: 'bitcoin', reason: new Error('no signer') },
      ]);
      const actions = await setup();
      await expect(actions.getAllAccountAddresses(0)).rejects.toThrow(
        'Could not get bitcoin address: no signer',
      );
    });

    it('propagates loadAddresses rejections', async () => {
      loadAddresses.mockRejectedValue(new Error('network down'));
      const actions = await setup();
      await expect(actions.getAllAccountAddresses(0)).rejects.toThrow('network down');
    });
  });

  describe('exposed state', () => {
    it('passes through activeWalletId and status', async () => {
      const actions = await setup();
      expect(actions.activeWalletId).toBe(WALLET_ID);
      expect(actions.status).toBe('unlocked');
    });

    it('reflects the latest wallet manager state on re-render', async () => {
      const { result, rerender } = await renderHook(() => useWalletActions());
      expect(result.current.status).toBe('unlocked');

      (useWalletManager as unknown as jest.Mock).mockReturnValue({
        ...wm,
        status: 'locked',
        activeWalletId: null,
      });
      await rerender({});

      expect(result.current.status).toBe('locked');
      expect(result.current.activeWalletId).toBeNull();
    });
  });
});
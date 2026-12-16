import { ASSET_MAP } from '@/wdk/networks';
import { quoteSendFee, redeemCoupon, sendAsset } from '@/wdk/useSend';
import { WalletAccountEvm } from '@tetherto/wdk-wallet-evm';

// Native/worklet packages can't run under Jest, so mock them.
jest.mock('@tetherto/wdk-wallet-evm-7702-gasless', () => ({
  WalletAccountEvm7702Gasless: jest.fn(),
}));

jest.mock('@tetherto/wdk-wallet-evm', () => ({
  __esModule: true,
  default: jest.fn(),
  WalletAccountEvm: { fromPrivateKey: jest.fn() },
}));

// Real ASSET_MAP is replaced by an empty Map that each test fills.
jest.mock('@/wdk/networks', () => ({ ASSET_MAP: new Map() }));

type FakeAssetOpts = {
  native?: boolean;
  decimals?: number;
  network?: string;
  contract?: string;
};

const makeAsset = ({
  native = false,
  decimals = 6,
  network = 'sepolia',
  contract = '0xTOKEN',
}: FakeAssetOpts = {}) => ({
  isNative: () => native,
  getDecimals: () => decimals,
  getNetwork: () => network,
  getContractAddress: () => contract,
});

const TO = '0xRecipient';

describe('send helpers', () => {
  const assets = ASSET_MAP as unknown as Map<string, any>;

  beforeEach(() => {
    assets.clear();
    jest.clearAllMocks();
  });

  describe('sendAsset', () => {
    it('returns an error for an unknown asset', async () => {
      const account = { send: jest.fn() };
      const res = await sendAsset(account, { assetId: 'nope', to: TO, amount: '1' });
      expect(res).toEqual({ hash: null, fee: null, error: 'Unknown asset' });
      expect(account.send).not.toHaveBeenCalled();
    });

    it.each(['abc', '', '0', '-1', '-0.5', 'Infinity', 'NaN'])(
      'rejects invalid amount %p without calling the account',
      async (amount) => {
        assets.set('usdt', makeAsset());
        const account = { send: jest.fn(), extension: jest.fn() };
        const res = await sendAsset(account, { assetId: 'usdt', to: TO, amount });
        expect(res).toEqual({
          hash: null,
          fee: null,
          error: 'Enter a valid positive amount',
        });
        expect(account.send).not.toHaveBeenCalled();
        expect(account.extension).not.toHaveBeenCalled();
      },
    );

    describe('native assets', () => {
      it('converts to base units and calls account.send', async () => {
        const asset = makeAsset({ native: true, decimals: 8, network: 'bitcoin' });
        assets.set('btc', asset);
        const account = { send: jest.fn().mockResolvedValue({ hash: '0xabc', fee: 250 }) };

        const res = await sendAsset(account, { assetId: 'btc', to: TO, amount: '0.015' });

        expect(account.send).toHaveBeenCalledWith({ to: TO, asset, amount: '1500000' });
        expect(res).toEqual({ hash: '0xabc', fee: '250', error: null });
      });

      it('returns null hash/fee when the result has neither', async () => {
        assets.set('eth', makeAsset({ native: true, decimals: 18 }));
        const account = { send: jest.fn().mockResolvedValue({}) };
        const res = await sendAsset(account, { assetId: 'eth', to: TO, amount: '1' });
        expect(res).toEqual({ hash: null, fee: null, error: null });
      });

      it('handles an undefined result', async () => {
        assets.set('eth', makeAsset({ native: true, decimals: 18 }));
        const account = { send: jest.fn().mockResolvedValue(undefined) };
        const res = await sendAsset(account, { assetId: 'eth', to: TO, amount: '1' });
        expect(res).toEqual({ hash: null, fee: null, error: null });
      });

      it('keeps a fee of 0 as the string "0"', async () => {
        assets.set('eth', makeAsset({ native: true, decimals: 18 }));
        const account = { send: jest.fn().mockResolvedValue({ hash: '0x1', fee: 0 }) };
        const res = await sendAsset(account, { assetId: 'eth', to: TO, amount: '1' });
        expect(res.fee).toBe('0');
      });

      it('surfaces result.error when success is false', async () => {
        assets.set('eth', makeAsset({ native: true, decimals: 18 }));
        const account = {
          send: jest.fn().mockResolvedValue({ success: false, error: 'insufficient funds' }),
        };
        const res = await sendAsset(account, { assetId: 'eth', to: TO, amount: '1' });
        expect(res).toEqual({ hash: null, fee: null, error: 'insufficient funds' });
      });

      it('falls back to "Transfer failed" when success is false with no error', async () => {
        assets.set('eth', makeAsset({ native: true, decimals: 18 }));
        const account = { send: jest.fn().mockResolvedValue({ success: false }) };
        const res = await sendAsset(account, { assetId: 'eth', to: TO, amount: '1' });
        expect(res.error).toBe('Transfer failed');
      });
    });

    describe('token assets', () => {
      it('calls extension().transfer with a bigint amount', async () => {
        assets.set('usdt', makeAsset({ decimals: 6, contract: '0xUSDT' }));
        const transfer = jest.fn().mockResolvedValue({ hash: '0xtok', fee: 5 });
        const account = { extension: jest.fn(() => ({ transfer })) };

        const res = await sendAsset(account, { assetId: 'usdt', to: TO, amount: '12.5' });

        expect(transfer).toHaveBeenCalledWith({
          token: '0xUSDT',
          recipient: TO,
          amount: 12500000n,
        });
        expect(res).toEqual({ hash: '0xtok', fee: '5', error: null });
      });

      it('defaults fee to "0" when the result has none (sponsored)', async () => {
        assets.set('usdt', makeAsset());
        const account = {
          extension: () => ({ transfer: jest.fn().mockResolvedValue({ hash: '0xtok' }) }),
        };
        const res = await sendAsset(account, { assetId: 'usdt', to: TO, amount: '1' });
        expect(res).toEqual({ hash: '0xtok', fee: '0', error: null });
      });
    });

    describe('error handling', () => {
      const failingAccount = (err: unknown) => ({
        send: jest.fn().mockRejectedValue(err),
        extension: () => ({ transfer: jest.fn().mockRejectedValue(err) }),
      });

      it('passes through a normal error message (trimmed)', async () => {
        assets.set('usdt', makeAsset());
        const res = await sendAsset(failingAccount(new Error('  nonce too low  ')), {
          assetId: 'usdt',
          to: TO,
          amount: '1',
        });
        expect(res).toEqual({ hash: null, fee: null, error: 'nonce too low' });
      });

      it.each([
        ['empty message', { message: '' }],
        ['whitespace message', { message: '   ' }],
        ['no message', {}],
        ['null error', null],
      ])('falls back to "Transfer failed" for %s', async (_label, err) => {
        assets.set('usdt', makeAsset());
        const res = await sendAsset(failingAccount(err), { assetId: 'usdt', to: TO, amount: '1' });
        expect(res.error).toBe('Transfer failed');
      });

      it('shows the friendly bundler message when code is UNKNOWN', async () => {
        assets.set('usdt', makeAsset({ network: 'sepolia' }));
        const res = await sendAsset(failingAccount({ code: 'UNKNOWN', message: '' }), {
          assetId: 'usdt',
          to: TO,
          amount: '1',
        });
        expect(res.hash).toBeNull();
        expect(res.error).toContain('bundler/paymaster API key for sepolia');
        expect(res.error).toContain('EXPO_PUBLIC_EVM_SEPOLIA_BUNDLER_URL');
        expect(res.error).toContain('_PAYMASTER_URL');
      });

      it('detects the UNKNOWN code when it is embedded in the message JSON', async () => {
        assets.set('usdt', makeAsset({ network: 'polygon' }));
        const err = new Error('{"code":"UNKNOWN","message":"","error":""}');
        const res = await sendAsset(failingAccount(err), { assetId: 'usdt', to: TO, amount: '1' });
        expect(res.error).toContain('EXPO_PUBLIC_EVM_POLYGON_BUNDLER_URL');
      });

      it('detects the single-quote variant of the embedded code', async () => {
        assets.set('usdt', makeAsset({ network: 'polygon' }));
        const err = new Error("{'code':'UNKNOWN'}");
        const res = await sendAsset(failingAccount(err), { assetId: 'usdt', to: TO, amount: '1' });
        expect(res.error).toContain('bundler/paymaster API key');
      });

      it('applies the friendly error on the native path too', async () => {
        assets.set('eth', makeAsset({ native: true, decimals: 18, network: 'ethereum' }));
        const res = await sendAsset(failingAccount({ code: 'UNKNOWN' }), {
          assetId: 'eth',
          to: TO,
          amount: '1',
        });
        expect(res.error).toContain('EXPO_PUBLIC_EVM_ETHEREUM_BUNDLER_URL');
      });
    });
  });

  describe('quoteSendFee', () => {
    it('returns null fee for an unknown asset', async () => {
      const account = { estimateFee: jest.fn() };
      expect(await quoteSendFee(account, 'nope', TO, '1')).toEqual({
        fee: null,
        isSponsored: false,
      });
    });

    it('returns a sponsored zero fee for non-bitcoin networks without calling estimateFee', async () => {
      assets.set('usdt', makeAsset({ network: 'sepolia' }));
      const account = { estimateFee: jest.fn() };
      expect(await quoteSendFee(account, 'usdt', TO, '1')).toEqual({
        fee: '0',
        isSponsored: true,
      });
      expect(account.estimateFee).not.toHaveBeenCalled();
    });

    describe('bitcoin', () => {
      const btc = () => makeAsset({ native: true, decimals: 8, network: 'bitcoin' });

      it('calls estimateFee with base units and returns the fee as a string', async () => {
        const asset = btc();
        assets.set('btc', asset);
        const account = { estimateFee: jest.fn().mockResolvedValue({ fee: 420 }) };

        const res = await quoteSendFee(account, 'btc', TO, '0.001');

        expect(account.estimateFee).toHaveBeenCalledWith({ to: TO, asset, amount: '100000' });
        expect(res).toEqual({ fee: '420', isSponsored: false });
      });

      it.each(['abc', '0', '-1', 'Infinity'])(
        'returns null fee for invalid amount %p',
        async (amount) => {
          assets.set('btc', btc());
          const account = { estimateFee: jest.fn() };
          expect(await quoteSendFee(account, 'btc', TO, amount)).toEqual({
            fee: null,
            isSponsored: false,
          });
          expect(account.estimateFee).not.toHaveBeenCalled();
        },
      );

      it('returns null fee when success is false', async () => {
        assets.set('btc', btc());
        const account = { estimateFee: jest.fn().mockResolvedValue({ success: false }) };
        expect(await quoteSendFee(account, 'btc', TO, '1')).toEqual({
          fee: null,
          isSponsored: false,
        });
      });

      it('returns null fee when estimateFee throws', async () => {
        assets.set('btc', btc());
        const account = { estimateFee: jest.fn().mockRejectedValue(new Error('boom')) };
        expect(await quoteSendFee(account, 'btc', TO, '1')).toEqual({
          fee: null,
          isSponsored: false,
        });
      });

      it('returns null fee when estimateFee resolves undefined', async () => {
        assets.set('btc', btc());
        const account = { estimateFee: jest.fn().mockResolvedValue(undefined) };
        expect(await quoteSendFee(account, 'btc', TO, '1')).toEqual({
          fee: null,
          isSponsored: false,
        });
      });
    });
  });

  describe('redeemCoupon', () => {
    const SIGNATURE_HEX = 'ab'.repeat(65); // 65-byte signature = 130 hex chars
    const params = {
      contract: '0xContract',
      to: '0xClaimer',
      couponKey: '0xcouponPrivateKey',
      chainId: 11155111,
    };

    const pad32 = (hex: string) => hex.padStart(64, '0');

    let signTypedData: jest.Mock;
    let logSpy: jest.SpyInstance;

    beforeEach(() => {
      signTypedData = jest.fn().mockResolvedValue('0x' + SIGNATURE_HEX);
      (WalletAccountEvm.fromPrivateKey as jest.Mock).mockReturnValue({ signTypedData });
      logSpy = jest.spyOn(console, 'log').mockImplementation(() => {});
    });

    afterEach(() => logSpy.mockRestore());

    it('builds the coupon account from the coupon key', async () => {
      const account = {
        extension: () => ({ sendTransaction: jest.fn().mockResolvedValue({ hash: '0x1' }) }),
      };
      await redeemCoupon(account, params);
      expect(WalletAccountEvm.fromPrivateKey).toHaveBeenCalledWith(params.couponKey);
    });

    it('signs the EIP-712 Claim typed data for the claimer', async () => {
      const account = {
        extension: () => ({ sendTransaction: jest.fn().mockResolvedValue({ hash: '0x1' }) }),
      };
      await redeemCoupon(account, params);
      expect(signTypedData).toHaveBeenCalledWith({
        domain: {
          name: 'Coupons',
          version: '1',
          chainId: 11155111n,
          verifyingContract: params.contract,
        },
        types: { Claim: [{ name: 'claimer', type: 'address' }] },
        message: { claimer: params.to },
      });
    });

    it('sends a claim(bytes) transaction with correctly ABI-encoded calldata', async () => {
      const sendTransaction = jest.fn().mockResolvedValue({ hash: '0xdead', fee: 77 });
      const account = { extension: () => ({ sendTransaction }) };

      const res = await redeemCoupon(account, params);

      const expectedData =
        '0xc63ff8dd' +
        pad32('20') + // offset
        pad32('41') + // length = 65 bytes
        SIGNATURE_HEX +
        '0'.repeat(62); // pad 130 hex chars up to 192 (3 words)

      expect(sendTransaction).toHaveBeenCalledWith({
        to: params.contract,
        value: 0n,
        data: expectedData,
      });
      expect(expectedData.length).toBe(2 + 8 + 64 + 64 + 192);
      expect(res).toEqual({ hash: '0xdead', fee: '77', error: null });
    });

    it('returns null fee when the result has none', async () => {
      const account = {
        extension: () => ({ sendTransaction: jest.fn().mockResolvedValue({ hash: '0xdead' }) }),
      };
      const res = await redeemCoupon(account, params);
      expect(res).toEqual({ hash: '0xdead', fee: null, error: null });
    });

    it('returns "Transfer failed" when sendTransaction resolves falsy', async () => {
      const account = {
        extension: () => ({ sendTransaction: jest.fn().mockResolvedValue(undefined) }),
      };
      const res = await redeemCoupon(account, params);
      expect(res).toEqual({ hash: null, fee: null, error: 'Transfer failed' });
    });

    it('rejects when signing fails (no internal try/catch)', async () => {
      signTypedData.mockRejectedValue(new Error('bad key'));
      const sendTransaction = jest.fn();
      const account = { extension: () => ({ sendTransaction }) };
      await expect(redeemCoupon(account, params)).rejects.toThrow('bad key');
      expect(sendTransaction).not.toHaveBeenCalled();
    });

    it('rejects when sendTransaction throws', async () => {
      const account = {
        extension: () => ({ sendTransaction: jest.fn().mockRejectedValue(new Error('rpc down')) }),
      };
      await expect(redeemCoupon(account, params)).rejects.toThrow('rpc down');
    });
  });
});
import { parseEip681, toPayment, Eip681Error, Eip681Request } from '@/wdk/parseEIP681';

const ADDR = '0x' + 'ab'.repeat(20);
const TOKEN = '0x' + 'cd'.repeat(20);
const RECIPIENT = '0x' + 'ef'.repeat(20);

const big = (s: string) => BigInt(s);
const MAX_UINT256 = BigInt('0x' + 'f'.repeat(64));

describe('parseEip681', () => {
  describe('scheme', () => {
    it('rejects non-ethereum URIs', () => {
      expect(() => parseEip681('bitcoin:abc')).toThrow(Eip681Error);
      expect(() => parseEip681('bitcoin:abc')).toThrow('Not an ethereum: URI');
      expect(() => parseEip681('')).toThrow('Not an ethereum: URI');
    });

    it('is case-insensitive and trims whitespace', () => {
      expect(parseEip681(`  ETHEREUM:${ADDR}  `)).toEqual({ target: ADDR, args: [] });
    });

    it('accepts the pay- prefix', () => {
      expect(parseEip681(`ethereum:pay-${ADDR}`)).toEqual({ target: ADDR, args: [] });
      expect(parseEip681(`ethereum:PAY-${ADDR}`)).toEqual({ target: ADDR, args: [] });
    });

    it('throws Eip681Error instances that are also Errors', () => {
      let caught: unknown;
      try {
        parseEip681('nope');
      } catch (e) {
        caught = e;
      }
      expect(caught).toBeInstanceOf(Error);
      expect(caught).toBeInstanceOf(Eip681Error);
    });
  });

  describe('target', () => {
    it('parses a plain address', () => {
      expect(parseEip681(`ethereum:${ADDR}`)).toEqual({ target: ADDR, args: [] });
    });

    it('accepts mixed-case addresses', () => {
      const mixed = '0xAbCdEf' + '0'.repeat(34);
      expect(parseEip681(`ethereum:${mixed}`).target).toBe(mixed);
    });

    it('accepts ENS names', () => {
      expect(parseEip681('ethereum:vitalik.eth').target).toBe('vitalik.eth');
      expect(parseEip681('ethereum:sub.name.eth').target).toBe('sub.name.eth');
    });

    it('percent-decodes the target', () => {
      expect(parseEip681('ethereum:vitalik%2Eeth').target).toBe('vitalik.eth');
    });

    it.each([
      ['too short', '0x123'],
      ['too long', '0x' + 'a'.repeat(41)],
      ['non-hex chars', '0x' + 'z'.repeat(40)],
      ['0x-prefixed ENS lookalike', '0xabc.eth'],
      ['name with no TLD', 'vitalik'],
    ])('rejects an invalid target (%s)', (_label, target) => {
      expect(() => parseEip681(`ethereum:${target}`)).toThrow('Invalid address or ENS name');
    });

    it('rejects bad percent-encoding', () => {
      expect(() => parseEip681('ethereum:%zz')).toThrow('Bad percent-encoding');
    });
  });

  describe('path structure', () => {
    it('rejects an empty path', () => {
      expect(() => parseEip681('ethereum:')).toThrow('Malformed URI');
    });

    it('rejects extra path segments', () => {
      expect(() => parseEip681(`ethereum:${ADDR}/transfer/extra`)).toThrow('Malformed URI');
    });

    it('rejects a non-numeric chain id', () => {
      expect(() => parseEip681(`ethereum:${ADDR}@abc`)).toThrow('Malformed URI');
    });
  });

  describe('chain id', () => {
    it('parses the chain id', () => {
      expect(parseEip681(`ethereum:${ADDR}@1`).chainId).toBe(1);
      expect(parseEip681(`ethereum:${ADDR}@11155111`).chainId).toBe(11155111);
    });

    it('leaves chainId undefined when absent', () => {
      expect(parseEip681(`ethereum:${ADDR}`).chainId).toBeUndefined();
    });

    it('rejects chain id 0', () => {
      expect(() => parseEip681(`ethereum:${ADDR}@0`)).toThrow('Invalid chain ID: 0');
    });

    it('rejects chain ids beyond the safe integer range', () => {
      expect(() => parseEip681(`ethereum:${ADDR}@99999999999999999999`)).toThrow(
        'Invalid chain ID',
      );
    });
  });

  describe('function name', () => {
    it('parses the function name', () => {
      expect(parseEip681(`ethereum:${TOKEN}/transfer`).functionName).toBe('transfer');
    });

    it('parses chain id and function together', () => {
      const r = parseEip681(`ethereum:${TOKEN}@137/transfer`);
      expect(r.chainId).toBe(137);
      expect(r.functionName).toBe('transfer');
    });

    it('percent-decodes the function name', () => {
      expect(parseEip681(`ethereum:${TOKEN}/trans%66er`).functionName).toBe('transfer');
    });
  });

  describe('value / gas parameters', () => {
    it('parses a plain integer value', () => {
      expect(parseEip681(`ethereum:${ADDR}?value=100`).value).toBe(big('100'));
    });

    it('parses scientific notation', () => {
      expect(parseEip681(`ethereum:${ADDR}?value=1e18`).value).toBe(big('1000000000000000000'));
      expect(parseEip681(`ethereum:${ADDR}?value=2.014e18`).value).toBe(
        big('2014000000000000000'),
      );
      expect(parseEip681(`ethereum:${ADDR}?value=1E3`).value).toBe(big('1000'));
    });

    it('ignores trailing zeros in the fraction', () => {
      expect(parseEip681(`ethereum:${ADDR}?value=1.50e1`).value).toBe(big('15'));
    });

    it('accepts value=0 and an explicit plus sign', () => {
      expect(parseEip681(`ethereum:${ADDR}?value=0`).value).toBe(big('0'));
      expect(parseEip681(`ethereum:${ADDR}?value=%2B5`).value).toBe(big('5'));
    });

    it('maps gas and gasLimit to gasLimit', () => {
      expect(parseEip681(`ethereum:${ADDR}?gas=21000`).gasLimit).toBe(big('21000'));
      expect(parseEip681(`ethereum:${ADDR}?gasLimit=21000`).gasLimit).toBe(big('21000'));
    });

    it('parses gasPrice', () => {
      expect(parseEip681(`ethereum:${ADDR}?gasPrice=2e9`).gasPrice).toBe(big('2000000000'));
    });

    it('parses several params together', () => {
      const r = parseEip681(`ethereum:${ADDR}@1?value=1&gas=21000&gasPrice=5`);
      expect(r).toEqual({
        target: ADDR,
        chainId: 1,
        args: [],
        value: big('1'),
        gasLimit: big('21000'),
        gasPrice: big('5'),
      });
    });

    it.each([
      ['value=1&value=2', 'Duplicate parameter: value'],
      ['gas=1&gas=2', 'Duplicate parameter: gas'],
      ['gas=1&gasLimit=2', 'Duplicate parameter: gasLimit'],
      ['gasPrice=1&gasPrice=1', 'Duplicate parameter: gasPrice'],
    ])('rejects duplicates (%s)', (query, message) => {
      expect(() => parseEip681(`ethereum:${ADDR}?${query}`)).toThrow(message);
    });

    it.each([
      ['negative', 'value=-5', 'Negative number'],
      ['fractional', 'value=1.5', 'Not a whole number'],
      ['fraction that needs a larger exponent', 'value=1.5e0', 'Not a whole number'],
      ['non-numeric', 'value=abc', 'Invalid number'],
      ['empty', 'value=', 'Invalid number'],
      ['exponent too large', 'value=1e78', 'Exponent too large'],
    ])('rejects a %s value', (_label, query, message) => {
      expect(() => parseEip681(`ethereum:${ADDR}?${query}`)).toThrow(message);
    });

    it('accepts the largest allowed exponent', () => {
      const v = parseEip681(`ethereum:${ADDR}?value=1e77`).value as bigint;
      expect(v.toString()).toBe('1' + '0'.repeat(77));
    });
  });

  describe('query string handling', () => {
    it('skips empty pairs', () => {
      expect(parseEip681(`ethereum:${ADDR}?&&value=1&`).value).toBe(big('1'));
    });

    it('accepts an empty query', () => {
      expect(parseEip681(`ethereum:${ADDR}?`)).toEqual({ target: ADDR, args: [] });
    });

    it.each(['value', '=1'])('rejects a malformed pair %p', (pair) => {
      expect(() => parseEip681(`ethereum:${ADDR}?${pair}`)).toThrow('Malformed parameter');
    });

    it('rejects bad percent-encoding in a value', () => {
      expect(() => parseEip681(`ethereum:${ADDR}?value=%zz`)).toThrow('Bad percent-encoding');
    });

    it('requires a function name for typed arguments', () => {
      expect(() => parseEip681(`ethereum:${ADDR}?uint256=1`)).toThrow(
        'Parameter uint256 needs a function name',
      );
    });
  });

  describe('typed arguments', () => {
    const call = (query: string) => parseEip681(`ethereum:${TOKEN}@1/transfer?${query}`);

    it('keeps arguments in URI order', () => {
      const r = call(`address=${RECIPIENT}&uint256=100`);
      expect(r.args).toEqual([
        { type: 'address', value: RECIPIENT },
        { type: 'uint256', value: big('100') },
      ]);
    });

    it('allows value alongside arguments without adding it to args', () => {
      const r = call(`address=${RECIPIENT}&value=5`);
      expect(r.args).toHaveLength(1);
      expect(r.value).toBe(big('5'));
    });

    describe('address', () => {
      it('accepts an address or ENS name', () => {
        expect(call(`address=${RECIPIENT}`).args[0].value).toBe(RECIPIENT);
        expect(call('address=vitalik.eth').args[0].value).toBe('vitalik.eth');
      });

      it('rejects an invalid address', () => {
        expect(() => call('address=0x123')).toThrow('Invalid address or ENS name');
      });
    });

    describe('bool', () => {
      it.each([
        ['true', true],
        ['1', true],
        ['false', false],
        ['0', false],
      ])('parses %s', (raw, expected) => {
        expect(call(`bool=${raw}`).args[0]).toEqual({ type: 'bool', value: expected });
      });

      it('rejects other values', () => {
        expect(() => call('bool=yes')).toThrow('Invalid bool: yes');
      });
    });

    describe('integers', () => {
      it('parses uint256 as bigint, including scientific notation', () => {
        expect(call('uint256=1e6').args[0]).toEqual({ type: 'uint256', value: big('1000000') });
      });

      it('treats bare "uint" and "int" as 256-bit', () => {
        expect(call('uint=5').args[0]).toEqual({ type: 'uint', value: big('5') });
        expect(call('int=-5').args[0]).toEqual({ type: 'int', value: big('-5') });
      });

      it('accepts the max uint256 and rejects one more', () => {
        expect(call(`uint256=${MAX_UINT256.toString()}`).args[0].value).toBe(MAX_UINT256);
        expect(() => call(`uint256=${(MAX_UINT256 + BigInt(1)).toString()}`)).toThrow(
          'does not fit in uint256',
        );
      });

      it('enforces uint8 bounds', () => {
        expect(call('uint8=0').args[0].value).toBe(big('0'));
        expect(call('uint8=255').args[0].value).toBe(big('255'));
        expect(() => call('uint8=256')).toThrow('does not fit in uint8');
      });

      it('enforces int8 bounds on both ends', () => {
        expect(call('int8=127').args[0].value).toBe(big('127'));
        expect(call('int8=-128').args[0].value).toBe(big('-128'));
        expect(() => call('int8=128')).toThrow('does not fit in int8');
        expect(() => call('int8=-129')).toThrow('does not fit in int8');
      });

      it('rejects negative unsigned integers', () => {
        expect(() => call('uint256=-1')).toThrow('Negative number');
      });

      it('rejects non-whole integers', () => {
        expect(() => call('uint256=1.5')).toThrow('Not a whole number');
      });

      it.each(['uint7', 'uint0', 'uint264', 'int12'])(
        'rejects the invalid integer width %s',
        (type) => {
          expect(() => call(`${type}=1`)).toThrow(`Invalid integer type: ${type}`);
        },
      );
    });

    describe('raw types', () => {
      it('keeps strings (percent-decoded)', () => {
        expect(call('string=hello%20world').args[0]).toEqual({
          type: 'string',
          value: 'hello world',
        });
      });

      it('keeps bytes values as raw strings', () => {
        expect(call('bytes32=0x1234').args[0]).toEqual({ type: 'bytes32', value: '0x1234' });
        expect(call('bytes=0xdeadbeef').args[0]).toEqual({
          type: 'bytes',
          value: '0xdeadbeef',
        });
      });

      it('keeps array types raw without validating them', () => {
        expect(call('address[]=whatever').args[0]).toEqual({
          type: 'address[]',
          value: 'whatever',
        });
        expect(call('uint256[2]=1,2').args[0]).toEqual({ type: 'uint256[2]', value: '1,2' });
      });
    });

    it.each(['foo', 'bytes33', 'bytes0', 'uint1024x', 'Address'])(
      'rejects the unknown type %s',
      (type) => {
        expect(() => call(`${type}=1`)).toThrow(`Unknown parameter: ${type}`);
      },
    );
  });

  describe('full URIs', () => {
    it('parses an ERC-20 transfer request', () => {
      expect(parseEip681(`ethereum:${TOKEN}@1/transfer?address=${RECIPIENT}&uint256=2.5e6`)).toEqual(
        {
          target: TOKEN,
          chainId: 1,
          functionName: 'transfer',
          args: [
            { type: 'address', value: RECIPIENT },
            { type: 'uint256', value: big('2500000') },
          ],
        },
      );
    });

    it('parses a native payment request', () => {
      expect(parseEip681(`ethereum:pay-${ADDR}@11155111?value=1e16`)).toEqual({
        target: ADDR,
        chainId: 11155111,
        args: [],
        value: big('10000000000000000'),
      });
    });
  });
});

describe('toPayment', () => {
  const request = (overrides: Partial<Eip681Request> = {}): Eip681Request => ({
    target: ADDR,
    args: [],
    ...overrides,
  });

  describe('native payments', () => {
    it('maps a request with no function to a native payment', () => {
      expect(toPayment(request({ value: big('5'), chainId: 1 }))).toEqual({
        kind: 'native',
        recipient: ADDR,
        amount: big('5'),
        chainId: 1,
      });
    });

    it('leaves amount undefined when the request has no value', () => {
      const p = toPayment(request());
      expect(p.kind).toBe('native');
      expect(p.amount).toBeUndefined();
      expect(p.chainId).toBeUndefined();
    });
  });

  describe('ERC-20 transfers', () => {
    const transfer = (overrides: Partial<Eip681Request> = {}) =>
      request({
        target: TOKEN,
        functionName: 'transfer',
        args: [
          { type: 'address', value: RECIPIENT },
          { type: 'uint256', value: big('1000') },
        ],
        ...overrides,
      });

    it('maps transfer(address,uint256) to an erc20 payment', () => {
      expect(toPayment(transfer({ chainId: 137 }))).toEqual({
        kind: 'erc20',
        token: TOKEN,
        recipient: RECIPIENT,
        amount: big('1000'),
        chainId: 137,
      });
    });

    it('allows a missing amount', () => {
      const p = toPayment(transfer({ args: [{ type: 'address', value: RECIPIENT }] }));
      expect(p).toMatchObject({ kind: 'erc20', token: TOKEN, recipient: RECIPIENT });
      expect(p.amount).toBeUndefined();
    });

    it('allows an explicit zero value', () => {
      expect(toPayment(transfer({ value: big('0') })).kind).toBe('erc20');
    });

    it.each([
      ['a different function', { functionName: 'approve' }],
      ['a non-zero ETH value', { value: big('1') }],
      ['no arguments', { args: [] }],
      [
        'a non-address first argument',
        { args: [{ type: 'string', value: RECIPIENT }, { type: 'uint256', value: big('1') }] },
      ],
      [
        'a non-uint256 amount',
        { args: [{ type: 'address', value: RECIPIENT }, { type: 'uint8', value: big('1') }] },
      ],
      [
        'an extra argument',
        {
          args: [
            { type: 'address', value: RECIPIENT },
            { type: 'uint256', value: big('1') },
            { type: 'bool', value: true },
          ],
        },
      ],
    ] as [string, Partial<Eip681Request>][])('rejects %s', (_label, overrides) => {
      expect(() => toPayment(transfer(overrides))).toThrow(Eip681Error);
      expect(() => toPayment(transfer(overrides))).toThrow('Unsupported contract call');
    });
  });

  describe('end to end with parseEip681', () => {
    it('turns an ERC-20 URI into a payment', () => {
      const uri = `ethereum:${TOKEN}@1/transfer?address=${RECIPIENT}&uint256=1e6`;
      expect(toPayment(parseEip681(uri))).toEqual({
        kind: 'erc20',
        token: TOKEN,
        recipient: RECIPIENT,
        amount: big('1000000'),
        chainId: 1,
      });
    });

    it('turns a native URI into a payment', () => {
      expect(toPayment(parseEip681(`ethereum:${ADDR}?value=42`))).toEqual({
        kind: 'native',
        recipient: ADDR,
        amount: big('42'),
        chainId: undefined,
      });
    });

    it('rejects an arbitrary contract call URI', () => {
      const uri = `ethereum:${TOKEN}/approve?address=${RECIPIENT}&uint256=1`;
      expect(() => toPayment(parseEip681(uri))).toThrow('Unsupported contract call');
    });
  });
});
// EIP-681 payment request parser. No dependencies.
// ethereum:[pay-]<target>[@chainId][/function][?key=value&...]

export type Eip681Arg = { type: string; value: string | bigint | boolean };

export type Eip681Request = {
  target: string; // 0x address or ENS name
  chainId?: number;
  functionName?: string;
  args: Eip681Arg[]; // kept in URI order, which is the call order
  value?: bigint; // wei
  gasLimit?: bigint;
  gasPrice?: bigint; // wei
};

export type Payment = {
  kind: 'native' | 'erc20';
  recipient: string;
  amount?: bigint; // wei or token base units
  token?: string; // token contract, ERC-20 only
  chainId?: number;
};

export class Eip681Error extends Error {}

const ADDRESS = /^0x[0-9a-fA-F]{40}$/;
const ENS = /^[^\s/?@#&=.]+(\.[^\s/?@#&=.]+)+$/;
const ABI_TYPE =
  /^(address|bool|string|bytes([1-9]|[12]\d|3[0-2])?|u?int(\d{1,3})?)(\[\d*\])*$/;

function decode(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    throw new Eip681Error(`Bad percent-encoding: ${s}`);
  }
}

function assertTarget(s: string): string {
  if (ADDRESS.test(s)) return s;
  if (!s.startsWith('0x') && ENS.test(s)) return s;
  throw new Eip681Error(`Invalid address or ENS name: ${s}`);
}

// Handles "100", "-5", "1e18", "2.014e18". The result must be a whole number.
// Avoids ** on BigInt, which some Babel setups turn into Math.pow.
function parseInteger(s: string): bigint {
  const m = /^([+-])?(\d*)(?:\.(\d+))?(?:[eE](\d*))?$/.exec(s);
  if (!m || (!m[2] && !m[3])) throw new Eip681Error(`Invalid number: ${s}`);
  const [, sign, int = '', frac = '', exp = ''] = m;
  const exponent = Number(exp || '0');
  if (exponent > 77) throw new Eip681Error(`Exponent too large: ${s}`);
  const fraction = frac.replace(/0+$/, '');
  if (fraction.length > exponent) {
    throw new Eip681Error(`Not a whole number: ${s}`);
  }
  const digits = int + fraction + '0'.repeat(exponent - fraction.length);
  const n = BigInt(digits || '0');
  return sign === '-' ? -n : n;
}

function parseUnsigned(s: string): bigint {
  const n = parseInteger(s);
  if (n < BigInt(0)) throw new Eip681Error(`Negative number: ${s}`);
  return n;
}

function parseArg(type: string, raw: string): Eip681Arg {
  const match = ABI_TYPE.exec(type);
  if (!match) throw new Eip681Error(`Unknown parameter: ${type}`);
  if (type.endsWith(']')) return { type, value: raw }; // arrays stay raw

  if (type === 'address') return { type, value: assertTarget(raw) };
  if (type === 'bool') {
    if (raw === 'true' || raw === '1') return { type, value: true };
    if (raw === 'false' || raw === '0') return { type, value: false };
    throw new Eip681Error(`Invalid bool: ${raw}`);
  }
  if (type.startsWith('uint') || type.startsWith('int')) {
    const bits = Number(match[3] || '256');
    if (bits < 8 || bits > 256 || bits % 8 !== 0) {
      throw new Eip681Error(`Invalid integer type: ${type}`);
    }
    const signed = type.startsWith('int');
    const n = signed ? parseInteger(raw) : parseUnsigned(raw);
    const magnitude = signed && n < BigInt(0) ? -n - BigInt(1) : n;
    const length = magnitude === BigInt(0) ? 0 : magnitude.toString(2).length;
    if (length > (signed ? bits - 1 : bits)) {
      throw new Eip681Error(`${raw} does not fit in ${type}`);
    }
    return { type, value: n };
  }
  return { type, value: raw };
}

export function parseEip681(uri: string): Eip681Request {
  const scheme = /^ethereum:(pay-)?/i.exec(uri.trim());
  if (!scheme) throw new Eip681Error('Not an ethereum: URI');
  const rest = uri.trim().slice(scheme[0].length);

  const q = rest.indexOf('?');
  const path = q === -1 ? rest : rest.slice(0, q);
  const query = q === -1 ? '' : rest.slice(q + 1);

  const m = /^([^@/]+)(?:@(\d+))?(?:\/([^/]+))?$/.exec(path);
  if (!m) throw new Eip681Error('Malformed URI');
  const [, target, chain, fn] = m;

  const result: Eip681Request = { target: assertTarget(decode(target)), args: [] };

  if (chain !== undefined) {
    const chainId = Number(chain);
    if (!Number.isSafeInteger(chainId) || chainId === 0) {
      throw new Eip681Error(`Invalid chain ID: ${chain}`);
    }
    result.chainId = chainId;
  }
  if (fn !== undefined) result.functionName = decode(fn);

  for (const pair of query.split('&')) {
    if (!pair) continue;
    const eq = pair.indexOf('=');
    if (eq < 1) throw new Eip681Error(`Malformed parameter: ${pair}`);
    const key = decode(pair.slice(0, eq));
    const raw = decode(pair.slice(eq + 1));

    if (key === 'value' || key === 'gas' || key === 'gasLimit' || key === 'gasPrice') {
      const field = key === 'gas' ? 'gasLimit' : key;
      if (result[field] !== undefined) {
        throw new Eip681Error(`Duplicate parameter: ${key}`);
      }
      result[field] = parseUnsigned(raw);
    } else {
      if (!result.functionName) {
        throw new Eip681Error(`Parameter ${key} needs a function name`);
      }
      result.args.push(parseArg(key, raw));
    }
  }
  return result;
}

// Narrows a request to a plain transfer. Throws for any other contract call.
export function toPayment(r: Eip681Request): Payment {
  if (!r.functionName) {
    return { kind: 'native', recipient: r.target, amount: r.value, chainId: r.chainId };
  }
  const [to, amount, extra] = r.args;
  if (
    r.functionName !== 'transfer' ||
    to?.type !== 'address' ||
    (amount && amount.type !== 'uint256') ||
    extra ||
    (r.value !== undefined && r.value !== BigInt(0))
  ) {
    throw new Eip681Error('Unsupported contract call');
  }
  return {
    kind: 'erc20',
    token: r.target,
    recipient: to.value as string,
    amount: amount?.value as bigint | undefined,
    chainId: r.chainId,
  };
}
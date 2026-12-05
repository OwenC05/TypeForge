/** SplitMix64 v1. Each named stream starts at seed XOR its fixed domain constant.
 * Arithmetic is modulo 2^64. Draws use the high 53 bits as a uniform [0,1) double.
 * Keep these constants, bit order and stream consumers fixed for experiment-v1 replay. */
export const ALGORITHM = 'splitmix64-v1' as const;
const domains = {
  forms: 0x243f6a8885a308d3n, order: 0x13198a2e03707344n,
  allocation: 0xa4093822299f31d0n, bootstrap: 0x082efa98ec4e6c89n,
};

export function randomSeed(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  return Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
}

export function stream(seed: string, domain: keyof typeof domains) {
  if (!/^[a-f0-9]{16}$/.test(seed)) throw new RangeError('Expected a 64-bit hexadecimal seed.');
  let state = BigInt('0x' + seed) ^ domains[domain];
  return () => {
    state = BigInt.asUintN(64, state + 0x9e3779b97f4a7c15n);
    let z = BigInt.asUintN(64, (state ^ (state >> 30n)) * 0xbf58476d1ce4e5b9n);
    z = BigInt.asUintN(64, (z ^ (z >> 27n)) * 0x94d049bb133111ebn);
    return Number((z ^ (z >> 31n)) >> 11n) / 2 ** 53;
  };
}

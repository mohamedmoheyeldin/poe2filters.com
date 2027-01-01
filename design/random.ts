/**
 * Seeded random numbers for the makers of looks and sounds: the Mersenne Twister (MT19937), drawn
 * from the way Python's random module does. The looks were first made with Python, and a look must
 * never change once players use it, so the same seed has to keep giving the same picks.
 */
import { createHash } from "node:crypto";

const N = 624, M = 397;

/** A seed from a name (a look's id): the first 48 bits of its SHA-256, as two 32-bit words, lowest first. */
export function seedFrom(name: string): number[] {
  const n = Number.parseInt(createHash("sha256").update(name).digest("hex").slice(0, 12), 16);
  const high = Math.floor(n / 2 ** 32);
  return high ? [n >>> 0, high] : [n >>> 0];
}

export class SeededRandom {
  private readonly mt = new Uint32Array(N);
  private at = N;

  constructor(key: number[]) {
    const mt = this.mt;
    mt[0] = 19650218;
    for (let i = 1; i < N; i++) mt[i] = Math.imul(1812433253, mt[i - 1] ^ (mt[i - 1] >>> 30)) + i;
    let i = 1;
    const next = () => {
      i++;
      if (i >= N) { mt[0] = mt[N - 1]; i = 1; }
    };
    for (let k = 0; k < Math.max(N, key.length); k++) {
      const j = k % key.length;
      mt[i] = (mt[i] ^ Math.imul(mt[i - 1] ^ (mt[i - 1] >>> 30), 1664525)) + key[j] + j;
      next();
    }
    for (let k = 0; k < N - 1; k++) {
      mt[i] = (mt[i] ^ Math.imul(mt[i - 1] ^ (mt[i - 1] >>> 30), 1566083941)) - i;
      next();
    }
    mt[0] = 0x80000000;
  }

  /** The next 32 random bits. */
  private word(): number {
    const mt = this.mt;
    if (this.at >= N) {
      for (let k = 0; k < N; k++) {
        const y = (mt[k] & 0x80000000) | (mt[(k + 1) % N] & 0x7fffffff);
        mt[k] = mt[(k + M) % N] ^ (y >>> 1) ^ (y & 1 ? 0x9908b0df : 0);
      }
      this.at = 0;
    }
    let y = mt[this.at++];
    y ^= y >>> 11;
    y ^= (y << 7) & 0x9d2c5680;
    y ^= (y << 15) & 0xefc60000;
    return (y ^ (y >>> 18)) >>> 0;
  }

  /** A number from 0 up to, not including, 1. */
  random(): number {
    const a = this.word() >>> 5, b = this.word() >>> 6;
    return (a * 67108864 + b) / 9007199254740992;
  }

  /** A number from a to b. */
  uniform(a: number, b: number): number {
    return a + (b - a) * this.random();
  }

  /** Normally distributed, mean 0 and deviation 1 (Box-Muller): one sample of white noise. */
  normal(): number {
    return Math.sqrt(-2 * Math.log(1 - this.random())) * Math.cos(2 * Math.PI * this.random());
  }

  /** A whole number from 0 up to, not including, n. */
  private below(n: number): number {
    const bits = 32 - Math.clz32(n);
    let r = this.word() >>> (32 - bits);
    while (r >= n) r = this.word() >>> (32 - bits);
    return r;
  }

  choice<T>(list: readonly T[]): T {
    return list[this.below(list.length)];
  }

  /** `count` different items, in random order (for short lists). */
  sample<T>(list: readonly T[], count: number): T[] {
    const pool = [...list];
    return Array.from({ length: count }, (_, i) => {
      const j = this.below(pool.length - i);
      const picked = pool[j];
      pool[j] = pool[pool.length - i - 1];
      return picked;
    });
  }
}

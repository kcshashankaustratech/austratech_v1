import argon2 from 'argon2';
import { z } from 'zod';

const OPTS = { type: argon2.argon2id };

export const hashPassword = (plain) => argon2.hash(plain, OPTS);
export const verifyPassword = async (hash, plain) => {
  try {
    return await argon2.verify(hash, plain);
  } catch {
    return false;
  }
};

// Length over composition rules (NIST 800-63B). Max stops hash-DoS.
export const passwordSchema = z
  .string()
  .min(12, 'Password must be at least 12 characters')
  .max(128, 'Password must be at most 128 characters');

let dummyHash;
/** Burns comparable CPU time when the account does not exist, to blunt user enumeration by timing. */
export async function burnPasswordCheck(plain) {
  dummyHash ??= await hashPassword('timing-equalisation-password');
  await verifyPassword(dummyHash, plain);
}

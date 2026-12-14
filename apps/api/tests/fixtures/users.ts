import { hash } from '@node-rs/bcrypt';

/** Bcrypt cost 12 in tests exactly as in production (BR1.4). */
export const BCRYPT_COST = 12;

/** Test user fixture shape. */
export interface TestUser {
  readonly employeeId: string;
  readonly email: string;
  readonly displayName: string;
  readonly role: 'employee' | 'admin';
  /** Plaintext password — used to exercise login in tests only. */
  readonly password: string;
}

/** The fixture set: an employee, an admin and a plain (non-privileged) user. */
export const testUsers: readonly TestUser[] = [
  {
    employeeId: 'emp-100',
    email: 'alice@example.com',
    displayName: 'Alice Employee',
    role: 'employee',
    password: 'correct-horse-battery',
  },
  {
    employeeId: 'emp-200',
    email: 'admin@example.com',
    displayName: 'Ada Admin',
    role: 'admin',
    password: 'admin-passphrase-9',
  },
  {
    employeeId: 'emp-300',
    email: 'bob@example.com',
    displayName: 'Bob Employee',
    role: 'employee',
    password: 'bob-password-7',
  },
];

/**
 * Bcrypt hashes are salted, so they must be generated at run time. The cache
 * key is the password; cost 12 keeps one-off generation fast enough while
 * exercising the exact production cost (BR1.4).
 */
const hashCache = new Map<string, string>();

export async function bcryptHash(plaintext: string): Promise<string> {
  const cached = hashCache.get(plaintext);
  if (cached) {
    return cached;
  }
  const digest = await hash(plaintext, BCRYPT_COST);
  hashCache.set(plaintext, digest);
  return digest;
}

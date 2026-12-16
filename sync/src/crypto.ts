import { EncryptedSyncPackageSchema, SYNC_FORMAT, SYNC_FORMAT_VERSION, type EncryptedSyncPackage } from '@eco/contracts';

/**
 * Chiffrement facultatif d'un paquet par mot de passe : AES-256-GCM (chiffrement authentifié :
 * une modification du fichier est détectée), clé dérivée du mot de passe par PBKDF2-SHA-256.
 * Le mot de passe n'est jamais enregistré.
 */
export const KDF_ITERATIONS = 600_000;
export const MIN_PASSWORD_LENGTH = 8;

export class WrongPasswordError extends Error {
  override name = 'WrongPasswordError';
}

const subtle = (): SubtleCrypto => {
  const s = globalThis.crypto?.subtle;
  if (!s) throw new Error('Le chiffrement n’est pas disponible ici (contexte non sécurisé).');
  return s;
};
export const encryptionAvailable = (): boolean => !!globalThis.crypto?.subtle;

function toBase64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
function fromBase64(text: string): Uint8Array<ArrayBuffer> {
  const s = atob(text);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

async function deriveKey(password: string, salt: Uint8Array<ArrayBuffer>, iterations: number): Promise<CryptoKey> {
  const base = await subtle().importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveKey']);
  return subtle().deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

export async function encryptText(plain: string, password: string, iterations = KDF_ITERATIONS): Promise<EncryptedSyncPackage> {
  if (password.length < MIN_PASSWORD_LENGTH) throw new Error(`Mot de passe trop court (${MIN_PASSWORD_LENGTH} caractères au moins).`);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(password, salt, iterations);
  const data = new Uint8Array(await subtle().encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(plain)));
  return {
    format: SYNC_FORMAT,
    version: SYNC_FORMAT_VERSION,
    encrypted: true,
    kdf: { name: 'PBKDF2', hash: 'SHA-256', iterations, salt: toBase64(salt) },
    cipher: { name: 'AES-GCM', iv: toBase64(iv) },
    data: toBase64(data),
  };
}

export async function decryptText(pkg: unknown, password: string): Promise<string> {
  const p = EncryptedSyncPackageSchema.parse(pkg);
  const key = await deriveKey(password, fromBase64(p.kdf.salt), p.kdf.iterations);
  try {
    const plain = await subtle().decrypt({ name: 'AES-GCM', iv: fromBase64(p.cipher.iv) }, key, fromBase64(p.data));
    return new TextDecoder().decode(plain);
  } catch {
    throw new WrongPasswordError('Mot de passe incorrect, ou paquet modifié depuis sa création.');
  }
}

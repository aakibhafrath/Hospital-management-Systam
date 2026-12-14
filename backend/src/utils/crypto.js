import crypto from 'node:crypto';
import { env } from '../config/env.js';

function getKey() {
  return crypto.createHash('sha256').update(String(env.encryptionKey)).digest();
}

export function encryptSensitive(plainText) {
  if (!plainText) return null;
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', getKey(), iv);
  const encrypted = Buffer.concat([cipher.update(String(plainText), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`;
}

export function decryptSensitive(cipherText) {
  if (!cipherText) return null;
  const parts = String(cipherText).split(':');
  if (parts.length !== 3) return cipherText;
  try {
    const [ivHex, tagHex, dataHex] = parts;
    const decipher = crypto.createDecipheriv(
      'aes-256-gcm',
      getKey(),
      Buffer.from(ivHex, 'hex')
    );
    decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
    const decrypted = Buffer.concat([
      decipher.update(Buffer.from(dataHex, 'hex')),
      decipher.final(),
    ]);
    return decrypted.toString('utf8');
  } catch {
    return '***DECRYPT_ERROR***';
  }
}

export function maskValue(value, visibleChars = 4) {
  if (!value) return '';
  const str = String(value);
  if (str.length <= visibleChars) return '*'.repeat(str.length);
  return `${'*'.repeat(Math.max(4, str.length - visibleChars))}${str.slice(-visibleChars)}`;
}

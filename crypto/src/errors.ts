/** Every failure the engine raises is a QyronCryptoError with a stable machine-readable code. */
export type QyronErrorCode =
  | 'INVALID_LENGTH'
  | 'INVALID_ENCODING'
  | 'INVALID_PUBLIC_KEY'
  | 'DEGENERATE_PUBLIC_KEY'
  | 'KEY_MISMATCH'
  | 'INVALID_SIGNATURE'
  | 'INVALID_AUTHORIZATION'
  | 'UNSUPPORTED_ALGORITHM'
  | 'UNSUPPORTED_VERSION'
  | 'UNSAFE_KDF_PARAMS'
  | 'BACKUP_MALFORMED'
  | 'BACKUP_DECRYPTION_FAILED'
  | 'RANDOMNESS_UNAVAILABLE';

export class QyronCryptoError extends Error {
  readonly code: QyronErrorCode;
  constructor(code: QyronErrorCode, message: string) {
    super(`${code}: ${message}`);
    this.name = 'QyronCryptoError';
    this.code = code;
  }
}

export const fail = (code: QyronErrorCode, message: string): never => {
  throw new QyronCryptoError(code, message);
};

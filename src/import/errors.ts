import type { ImportErrorCode, ImportErrorShape } from '../domain/contracts';

export class ImportError extends Error implements ImportErrorShape {
  override readonly name = 'ImportError';
  constructor(
    readonly code: ImportErrorCode,
    message: string,
    options?: ErrorOptions,
  ) {
    super(message, options);
  }
}

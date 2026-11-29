/**
 * Maximum allowed input length for redaction (200,000 characters).
 * Enforced to guarantee bounded linear-time execution and prevent ReDoS/DoS.
 */
export const MAX_INPUT_LENGTH = 200_000;

/**
 * Supported PII entity types detected by Veil's local redaction engine.
 */
export type EntityType =
  | 'AADHAAR'
  | 'PAN'
  | 'PHONE'
  | 'EMAIL'
  | 'IFSC'
  | 'UPI'
  | 'BANK_ACCOUNT'
  | 'CARD'
  | 'DOB'
  | 'NAME'
  | 'PIN_CODE';

/**
 * A non-sensitive summary of a redacted entity for UI display (Privacy Receipt).
 * Never contains the original raw value.
 */
export interface RedactedEntity {
  readonly type: EntityType;
  readonly placeholder: string;
  readonly count: number;
}

/**
 * Result returned by `redact()` and `redactAsync()`.
 */
export interface RedactionResult {
  readonly redactedText: string;
  readonly entities: readonly RedactedEntity[];
  /**
   * Opaque in-memory map from placeholder (e.g. `[AADHAAR_1]`) to original value.
   * Must NEVER be serialized, logged, persisted, or transmitted off-device.
   */
  readonly vault: ReadonlyMap<string, string>;
}

/**
 * Internal raw span match produced by a detector before overlap resolution.
 */
export interface RawMatch {
  readonly type: EntityType;
  readonly start: number;
  readonly end: number;
  readonly value: string;
  /** Lower number = higher priority when resolving overlapping spans. */
  readonly priority: number;
}

/**
 * Synchronous built-in detector interface.
 */
export type SyncDetector = (text: string) => readonly RawMatch[];

/**
 * Extension point for optional asynchronous detectors (e.g. an on-device LLM pass).
 */
export type AsyncDetector = (text: string) => Promise<readonly RawMatch[]>;

/**
 * Error codes emitted by the redaction engine.
 */
export type RedactionErrorCode = 'INPUT_TOO_LARGE';

/**
 * Typed error thrown when redaction input violates safety constraints.
 */
export class RedactionError extends Error {
  readonly code: RedactionErrorCode;
  readonly maxLength: number;
  readonly actualLength: number;

  constructor(code: RedactionErrorCode, message: string, maxLength: number, actualLength: number) {
    super(message);
    this.name = 'RedactionError';
    this.code = code;
    this.maxLength = maxLength;
    this.actualLength = actualLength;
  }
}

/**
 * Aggregated counts of redacted entities for the Privacy Receipt.
 */
export interface PrivacyStats {
  readonly totalOccurrences: number;
  readonly uniqueEntities: number;
  readonly byType: Readonly<Partial<Record<EntityType, number>>>;
}

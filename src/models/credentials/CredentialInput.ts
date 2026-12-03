export interface CredentialInput {
  name: string;
  secret: string;
  description?: string;
  tags?: string[];
  provider?: string;
  namespace?: string;
  metadata?: Record<string, unknown>;
  /** ISO 8601 timestamp after which the credential is deleted; null clears an existing expiry. */
  expiresAt?: string | null;
}

export interface SearchOptions {
  tags?: string[];
  namespace?: string;
  limit?: number;
}

export interface ListOptions {
  tags?: string[];
  namespace?: string;
}

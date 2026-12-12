/** The provider's token for a worker's bank account. Bank details are never stored or read here. */
export interface PayoutAccountRepository {
  /** Creates or replaces the worker's token. */
  save(userId: string, token: string): Promise<{ updatedAt: string }>;
  /** Whether the worker has an account. The token itself is never returned. */
  find(userId: string): Promise<{ updatedAt: string } | null>;
}

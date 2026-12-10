export function paymentRetryDelaySeconds(attempts: number): number {
  return Math.min(60 * 2 ** attempts, 3600);
}

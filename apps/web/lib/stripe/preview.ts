// Next runs production builds on previews too. Check the deployment target
// before either the lazy SDK client or the direct health probe can use a key.
export function stripeKeysAllowedOnDeployment(
  secretKey: string | undefined,
  publishableKey: string | undefined
): boolean {
  return (
    process.env.VERCEL_ENV !== 'preview' ||
    (secretKey?.startsWith('sk_test_') === true &&
      publishableKey?.startsWith('pk_test_') === true)
  );
}

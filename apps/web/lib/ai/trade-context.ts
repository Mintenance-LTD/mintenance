/** Prefer the actual source of a leak over a generic mention of water. */
export function specificTrade(input: string) {
  const text = input.toLowerCase();
  const leak =
    /\b(leak(?:ing|s|ed)?|leaky|drip(?:ping|s)?|water ingress|rainwater)\b/.test(
      text
    );
  if (!leak) return;
  if (/\b(boiler|radiator)s?\b/.test(text)) return 'heating';
  if (/\b(tap|pipe|sink|toilet|faucet|shower)s?\b/.test(text))
    return 'plumbing';
  if (
    /\b(roof|roofing|gutter|gutters|guttering|chimney|flashing|skylight)\b/.test(
      text
    )
  )
    return 'roofing';
}

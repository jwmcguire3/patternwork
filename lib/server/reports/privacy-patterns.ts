const LABELED_ACCOUNT_ID = /\b(?:account|acct|member|customer)[\s:#-]*(?:id|identifier|number|no\.?|#|code)[\s:#-]*([A-Z0-9-]{5,})\b/iu;
const BARE_ACCOUNT_ID = /\b(?:account|acct|member|customer)[\s:#-]+([A-Z0-9-]{5,})\b/iu;
const STREET_ADDRESS = /\b\d{1,6}\s+[\p{L}0-9.'-]+(?:\s+[\p{L}0-9.'-]+){0,5}\s+(?:street|st|road|rd|avenue|ave|boulevard|blvd|lane|ln|drive|dr|way|court|ct)\b/iu;
const PARAGRAPH_REFERENCE = /\b[Pp]aragraph[ \t]+[1-9]\d{0,2}(?=[ \t]+(?:(?:already|also|still)[ \t]+)?(?:describes|explains|mentions|states|names|shows)[ \t]+(?:the|a|an|this|that|how|your|their)\b)/gu;

/** A numbered paragraph can describe a drive or a way of coping. Only exclude
 * its ordinal from address detection. All other identity checks see the original. */
export function containsStreetAddress(value: string): boolean {
  return STREET_ADDRESS.test(value) && STREET_ADDRESS.test(value.replace(PARAGRAPH_REFERENCE, "paragraph"));
}

function looksLikeIdentifierToken(value: string, allowUppercaseWord: boolean): boolean {
  return /\d/u.test(value) || (allowUppercaseWord && /^[A-Z]{5,}$/u.test(value));
}

/** Match account or member identifiers without treating the next prose word as an ID. */
export function containsAccountIdentifier(value: string): boolean {
  const labeled = LABELED_ACCOUNT_ID.exec(value)?.[1];
  if (labeled && looksLikeIdentifierToken(labeled, true)) return true;
  const bare = BARE_ACCOUNT_ID.exec(value)?.[1];
  return Boolean(bare && looksLikeIdentifierToken(bare, false));
}

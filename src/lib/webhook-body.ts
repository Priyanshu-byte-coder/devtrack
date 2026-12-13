/**
 * The request body for a webhook's chosen content type. A form-encoded webhook
 * gets the JSON in a `payload` field, as GitHub's webhooks send it. Sign the
 * returned string, because that is what the receiver gets.
 */
export function encodeWebhookBody(
  payloadJson: string,
  contentType: string
): string {
  return contentType.startsWith("application/x-www-form-urlencoded")
    ? new URLSearchParams({ payload: payloadJson }).toString()
    : payloadJson;
}

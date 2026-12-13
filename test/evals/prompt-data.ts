/**
 * Parses the JSON inside the `<user_data>` block that `weeklyProductivityPrompt`
 * and `personalityReportPrompt` build for the `user` role, so tests can assert
 * on the structured values the model receives.
 */
export function parseUserData(data: string): Record<string, unknown> {
  const match = data.match(/<user_data>\n([\s\S]*)\n<\/user_data>/);
  if (!match) throw new Error("no <user_data> block found in prompt data");
  return JSON.parse(match[1]) as Record<string, unknown>;
}

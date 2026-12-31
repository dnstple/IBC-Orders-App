/** What's wrong with a new password, or null if it's fine. Used by the form and the server. */
export function passwordProblem(password: string): string | null {
  if (password.length < 8) return 'Use at least 8 characters.';
  if (new TextEncoder().encode(password).length > 72) return 'That\'s too long. Use up to 72 characters.';
  if (password !== password.trim()) return 'Take out the space at the start or end.';
  return null;
}

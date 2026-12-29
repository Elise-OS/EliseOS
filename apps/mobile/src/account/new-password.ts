/** Same rule as the box, checked before sending so the reason can be shown in plain words. */
export const MIN_PASSWORD_LENGTH = 12;

export type NewPasswordIssue = 'too-short' | 'different';

export const newPasswordIssue = (
  password: string,
  confirmation: string,
): NewPasswordIssue | null => {
  if (password.length < MIN_PASSWORD_LENGTH) return 'too-short';
  if (password !== confirmation) return 'different';
  return null;
};

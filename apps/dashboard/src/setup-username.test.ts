import { describe, expect, it } from 'vitest';
import { generateUsername, typedUsername } from './setup-username';

describe('username chosen during the setup', () => {
  it('shows the name exactly as it is saved', () => {
    expect(typedUsername('Hélène')).toBe('helene');
    expect(typedUsername('Hélène Le Goff')).toBe('helene.le.goff');
    expect(typedUsername('helene@example.org')).toBe('helene@example.org');
    expect(typedUsername('paul/breton!')).toBe('paulbreton');
  });

  it('suggests one from the first and last names', () => {
    expect(generateUsername(' Zoë ', "D'Arc")).toBe('zoe.d.arc');
    expect(generateUsername('Zoë', '')).toBe('');
  });
});

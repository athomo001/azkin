import { isPasswordStrong, passwordPolicyError } from './password-policy.util';

describe('password policy (mirror of the backend rule)', () => {
  it('asks for 8 characters for viewers and 12 for admins', () => {
    expect(isPasswordStrong('abcdefg1', 'viewer')).toBe(true);
    expect(isPasswordStrong('abcdefg1', 'admin')).toBe(false);
    expect(isPasswordStrong('abcdefghijk1', 'admin')).toBe(true);
  });

  it('requires a letter and a digit, letters in any alphabet', () => {
    expect(isPasswordStrong('12345678')).toBe(false);
    expect(isPasswordStrong('abcdefgh')).toBe(false);
    expect(isPasswordStrong('contraseña1')).toBe(true);
  });

  it('rejects more than 72 bytes, counting multi-byte characters', () => {
    expect(isPasswordStrong('a1' + 'x'.repeat(70))).toBe(true);
    expect(passwordPolicyError('a1' + 'ñ'.repeat(36))).toContain('72 bytes');
  });
});

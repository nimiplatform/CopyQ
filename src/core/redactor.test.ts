import { describe, expect, it } from 'vitest';
import {
  assertNoRawSecretsInText,
  deriveClipTitle,
  detectClipMime,
  redactText,
} from './redactor';

describe('Secret & PII Redactor', () => {
  it('detects and masks API keys, AWS keys, GitHub tokens, JWTs, Bearer tokens, passwords, emails, and phones', () => {
    const fakeOpenAiKey = 'sk-' + 'test9876543210abcdefghij';
    const fakeAwsKey = 'AKIA' + '1234567890ABCDEF';
    const fakeGhToken = 'ghp_' + 'AbCdEfGhIjKlMnOpQrStUvWx';
    const fakeJwt =
      'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.' +
      'eyJzdWIiOiJ1c2VyLTEyMyIsIm5hbWUiOiJTestUserIn0.' +
      'dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk';
    const fakeBearer = 'Bearer ' + 'tok_9876543210abcdef123456';

    const raw = [
      `OPENAI=${fakeOpenAiKey}`,
      `AWS=${fakeAwsKey}`,
      `GH=${fakeGhToken}`,
      `JWT=${fakeJwt}`,
      `Auth: ${fakeBearer}`,
      'password=superSecretValue99',
      'email: alice.tester@example.test',
      'phone: +1 (415) 555-0142',
    ].join('\n');

    const res = redactText(raw);

    expect(res.hasSecrets).toBe(true);
    expect(res.hasHighRiskSecrets).toBe(true);
    expect(res.findings.length).toBeGreaterThanOrEqual(8);

    expect(res.redacted).not.toContain(fakeOpenAiKey);
    expect(res.redacted).not.toContain(fakeAwsKey);
    expect(res.redacted).not.toContain(fakeGhToken);
    expect(res.redacted).not.toContain(fakeJwt);
    expect(res.redacted).not.toContain('tok_9876543210abcdef123456');
    expect(res.redacted).not.toContain('superSecretValue99');
    expect(res.redacted).not.toContain('alice.tester@example.test');
    expect(res.redacted).not.toContain('555-0142');

    expect(res.redacted).toContain('[REDACTED_API_KEY]');
    expect(res.redacted).toContain('[REDACTED_AWS_KEY]');
    expect(res.redacted).toContain('[REDACTED_GITHUB_TOKEN]');
    expect(res.redacted).toContain('[REDACTED_JWT]');
    expect(res.redacted).toContain('Bearer [REDACTED_TOKEN]');
    expect(res.redacted).toContain('password=[REDACTED_SECRET]');
    expect(res.redacted).toContain('[REDACTED_EMAIL]');
    expect(res.redacted).toContain('[REDACTED_PHONE]');

    // Already-redacted output must pass fail-closed verification
    expect(() => assertNoRawSecretsInText(res.redacted)).not.toThrow();
  });

  it('redacts PEM private key blocks and blocks unredacted text via assertNoRawSecretsInText', () => {
    const pem = [
      '-----BEGIN RSA PRIVATE KEY-----',
      'MIIBOgIBAAJBALeFakeKeyMaterial1234567890',
      '-----END RSA PRIVATE KEY-----',
    ].join('\n');

    const res = redactText(pem);
    expect(res.hasHighRiskSecrets).toBe(true);
    expect(res.redacted).toBe('[REDACTED_PRIVATE_KEY]');
    expect(() => assertNoRawSecretsInText(pem)).toThrow(/COPYQ_REDACTION_GUARD_BLOCKED/);
  });

  it('detects accurate CopyQ MIME types and derives clean titles', () => {
    expect(detectClipMime('{"hello":"world"}')).toBe('application/json');
    expect(detectClipMime('export const sum = (a: number, b: number) => {\n  return a + b;\n};')).toBe('code/ts');
    expect(detectClipMime('## Heading\n- [ ] Task item')).toBe('text/markdown');
    expect(detectClipMime('api_key=my_secret_value_1234')).toBe('redacted/secret');
    expect(detectClipMime('plain clipboard note')).toBe('text/plain');

    expect(deriveClipTitle('  ## My Heading\nSecond line')).toBe('My Heading');
    expect(deriveClipTitle('')).toBe('Untitled Clip');
  });
});

import type {
  ClipMimeType,
  RedactionResult,
  SecretFinding,
  SecretKind,
  SecretSeverity,
} from './types';

interface SecretRuleDef {
  readonly kind: SecretKind;
  readonly label: string;
  readonly severity: SecretSeverity;
  readonly pattern: RegExp;
  readonly replacement: string;
  readonly formatReplacement?: (match: RegExpExecArray) => string;
}

const SECRET_RULES: readonly SecretRuleDef[] = [
  {
    kind: 'private_key',
    label: 'Private Key Block',
    severity: 'high',
    pattern: /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----/g,
    replacement: '[REDACTED_PRIVATE_KEY]',
  },
  {
    kind: 'jwt',
    label: 'JSON Web Token (JWT)',
    severity: 'high',
    pattern: /\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g,
    replacement: '[REDACTED_JWT]',
  },
  {
    kind: 'aws_key',
    label: 'AWS Access Key',
    severity: 'high',
    pattern: /\b(?:AKIA|ASIA|ABIA|ACCA)[0-9A-Z]{16}\b/g,
    replacement: '[REDACTED_AWS_KEY]',
  },
  {
    kind: 'aws_key',
    label: 'AWS Secret Access Key',
    severity: 'high',
    pattern: /\b(aws_secret_access_key|AWS_SECRET_ACCESS_KEY)\s*([:=])\s*(['"]?)[A-Za-z0-9/+=]{24,}\3/g,
    replacement: '[REDACTED_AWS_SECRET]',
    formatReplacement: (m) => `${m[1]}${m[2]}${m[3]}[REDACTED_AWS_SECRET]${m[3]}`,
  },
  {
    kind: 'github_token',
    label: 'GitHub Token',
    severity: 'high',
    pattern: /\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})\b/g,
    replacement: '[REDACTED_GITHUB_TOKEN]',
  },
  {
    kind: 'api_key',
    label: 'API Key',
    severity: 'high',
    pattern: /\b(?:sk-(?:proj-|ant-|live-|test-)?[A-Za-z0-9_-]{16,}|sk_(?:live|test)_[A-Za-z0-9]{16,})\b/g,
    replacement: '[REDACTED_API_KEY]',
  },
  {
    kind: 'bearer_token',
    label: 'Bearer Token',
    severity: 'high',
    pattern: /\b(Bearer)\s+([A-Za-z0-9._~+/-]{18,}=*)/g,
    replacement: 'Bearer [REDACTED_TOKEN]',
    formatReplacement: (m) => `${m[1]} [REDACTED_TOKEN]`,
  },
  {
    kind: 'password_assignment',
    label: 'Password / Secret Value',
    severity: 'high',
    pattern:
      /\b(password|passwd|pwd|db_password|api[_-]?key|api[_-]?secret|client[_-]?secret|secret[_-]?key|access[_-]?token|auth[_-]?token|private[_-]?token)\s*([:=])\s*(['"]?)([^\s'",;\r\n]{4,})\3/gi,
    replacement: '[REDACTED_SECRET]',
    formatReplacement: (m) => {
      const value = m[4] ?? '';
      if (value.startsWith('[REDACTED_')) {
        return m[0];
      }
      return `${m[1]}${m[2]}${m[3]}[REDACTED_SECRET]${m[3]}`;
    },
  },
  {
    kind: 'email',
    label: 'Email Address',
    severity: 'medium',
    pattern: /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g,
    replacement: '[REDACTED_EMAIL]',
  },
  {
    kind: 'phone',
    label: 'Phone Number',
    severity: 'medium',
    pattern: /(?<!\w)(?:\+\d{1,3}[\s.-])?(?:\(\d{3}\)[\s.-]?|\d{3}[\s.-])\d{3}[\s.-]\d{4}(?!\w)/g,
    replacement: '[REDACTED_PHONE]',
  },
];

function maskForPreview(raw: string): string {
  const clean = raw.replace(/\s+/g, ' ').trim();
  if (clean.length <= 8) return '••••';
  return `${clean.slice(0, 4)}…${clean.slice(-3)}`;
}

interface CandidateFinding extends SecretFinding {
  readonly priority: number;
}

/**
 * Deterministically detects and masks secrets & PII (API keys, AWS keys, GitHub tokens,
 * JWTs, Bearer tokens, private keys, password/secret assignments, emails, phone numbers).
 */
export function redactText(input: string): RedactionResult {
  if (!input) {
    return {
      original: '',
      redacted: '',
      findings: [],
      hasSecrets: false,
      hasHighRiskSecrets: false,
      countsByKind: {},
    };
  }

  const candidates: CandidateFinding[] = [];

  for (let ruleIndex = 0; ruleIndex < SECRET_RULES.length; ruleIndex += 1) {
    const rule = SECRET_RULES[ruleIndex];
    const regex = new RegExp(rule.pattern.source, rule.pattern.flags);
    let match: RegExpExecArray | null;
    while ((match = regex.exec(input)) !== null) {
      const matchedText = match[0];
      if (!matchedText) {
        regex.lastIndex += 1;
        continue;
      }
      // Skip already redacted placeholder values in password assignments
      const replacement = rule.formatReplacement
        ? rule.formatReplacement(match)
        : rule.replacement;
      if (replacement === matchedText) {
        continue;
      }
      const start = match.index;
      const end = start + matchedText.length;
      candidates.push({
        kind: rule.kind,
        label: rule.label,
        severity: rule.severity,
        match: matchedText,
        maskedPreview: maskForPreview(matchedText),
        start,
        end,
        replacement,
        priority: rule.severity === 'high' ? 100 - ruleIndex : 50 - ruleIndex,
      });
    }
  }

  // Prioritize more specific / higher-severity rules first, then longer spans, then earlier start
  candidates.sort((a, b) => {
    if (b.priority !== a.priority) return b.priority - a.priority;
    const lenDiff = b.end - b.start - (a.end - a.start);
    if (lenDiff !== 0) return lenDiff;
    return a.start - b.start;
  });

  // Resolve overlapping spans deterministically while honoring rule specificity
  const accepted: SecretFinding[] = [];
  for (const cand of candidates) {
    const overlapsExisting = accepted.some(
      (existing) => cand.start < existing.end && cand.end > existing.start,
    );
    if (overlapsExisting) {
      continue;
    }
    accepted.push({
      kind: cand.kind,
      label: cand.label,
      severity: cand.severity,
      match: cand.match,
      maskedPreview: cand.maskedPreview,
      start: cand.start,
      end: cand.end,
      replacement: cand.replacement,
    });
  }

  // Restore document order before slicing output
  accepted.sort((a, b) => a.start - b.start);

  if (accepted.length === 0) {
    return {
      original: input,
      redacted: input,
      findings: [],
      hasSecrets: false,
      hasHighRiskSecrets: false,
      countsByKind: {},
    };
  }

  let output = '';
  let lastIndex = 0;
  const counts: Record<string, number> = {};
  let hasHighRisk = false;

  for (const finding of accepted) {
    output += input.slice(lastIndex, finding.start);
    output += finding.replacement;
    lastIndex = finding.end;
    counts[finding.kind] = (counts[finding.kind] ?? 0) + 1;
    if (finding.severity === 'high') {
      hasHighRisk = true;
    }
  }
  output += input.slice(lastIndex);

  return {
    original: input,
    redacted: output,
    findings: accepted,
    hasSecrets: true,
    hasHighRiskSecrets: hasHighRisk,
    countsByKind: counts,
  };
}

/**
 * Defense-in-depth fail-closed guard ensuring zero unredacted secrets or PII
 * remain in outbound local AI prompts or cross-app safe search responses.
 */
export function assertNoRawSecretsInText(text: string): void {
  const check = redactText(text);
  if (check.hasSecrets) {
    const labels = [...new Set(check.findings.map((f) => f.label))].join(', ');
    throw new Error(
      `COPYQ_REDACTION_GUARD_BLOCKED: Detected unredacted sensitive data (${labels}) before dispatch.`,
    );
  }
}

/**
 * Infers the most accurate CopyQ MIME format badge for a snippet.
 */
export function detectClipMime(content: string, explicitMime?: ClipMimeType): ClipMimeType {
  if (explicitMime) return explicitMime;
  const trimmed = content.trim();
  if (!trimmed) return 'text/plain';

  const scan = redactText(trimmed);
  if (scan.hasHighRiskSecrets || /\[REDACTED_[A-Z_]+\]/.test(trimmed)) {
    return 'redacted/secret';
  }

  if (
    (trimmed.startsWith('{') && trimmed.endsWith('}')) ||
    (trimmed.startsWith('[') && trimmed.endsWith(']'))
  ) {
    try {
      JSON.parse(trimmed);
      return 'application/json';
    } catch {
      // Fall through to code/plain checks
    }
  }

  if (
    /\b(export\s+(async\s+)?(function|const|interface|type|class)|import\s+.*from\s+['"]|interface\s+\w+\s*\{|=>\s*\{)/m.test(
      trimmed,
    )
  ) {
    return 'code/ts';
  }

  if (/^#{1,6}\s+\S/m.test(trimmed) || /^-\s+\[[ xX]\]\s+/m.test(trimmed) || /```[\s\S]*```/.test(trimmed)) {
    return 'text/markdown';
  }

  return 'text/plain';
}

export function deriveClipTitle(content: string, fallback = 'Untitled Clip'): string {
  const firstNonEmpty = content
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find((line) => line.length > 0);
  if (!firstNonEmpty) return fallback;
  const cleaned = firstNonEmpty.replace(/^#+\s*/, '').replace(/^[-*]\s+/, '');
  return cleaned.length > 64 ? `${cleaned.slice(0, 61)}…` : cleaned;
}

import { detectClipMime, redactText } from './redactor';
import type {
  ClipMimeType,
  CommandExecutionResult,
  CommandRule,
  DiffLine,
} from './types';

const TRACKING_PARAM_EXACT = new Set([
  'fbclid',
  'gclid',
  'dclid',
  'gbraid',
  'wbraid',
  'msclkid',
  'mc_cid',
  'mc_eid',
  'igshid',
  'si',
  'yclid',
  'spm',
  'ref',
  'ref_src',
  'ref_url',
  'vero_id',
  '_hsenc',
  '_hsmi',
]);

export function isTrackingQueryParam(key: string): boolean {
  const lower = key.toLowerCase();
  return lower.startsWith('utm_') || TRACKING_PARAM_EXACT.has(lower);
}

/**
 * Strips marketing/tracking query parameters from every http(s) URL in text
 * while keeping legitimate query params and hash fragments intact.
 */
export function stripTrackingParamsFromText(text: string): {
  readonly output: string;
  readonly removedCount: number;
} {
  let removedCount = 0;
  const urlPattern = /https?:\/\/[^\s<>()"']+/gi;

  const output = text.replace(urlPattern, (rawUrl) => {
    // Preserve trailing sentence punctuation outside the URL
    const trailingMatch = rawUrl.match(/[.,;:!?]+$/);
    const trailing = trailingMatch ? trailingMatch[0] : '';
    const candidate = trailing ? rawUrl.slice(0, -trailing.length) : rawUrl;

    try {
      const parsed = new URL(candidate);
      const keysToDelete: string[] = [];
      parsed.searchParams.forEach((_val, key) => {
        if (isTrackingQueryParam(key)) {
          keysToDelete.push(key);
        }
      });
      if (keysToDelete.length === 0) {
        return rawUrl;
      }
      for (const key of keysToDelete) {
        parsed.searchParams.delete(key);
      }
      removedCount += keysToDelete.length;
      return `${parsed.toString()}${trailing}`;
    } catch {
      return rawUrl;
    }
  });

  return { output, removedCount };
}

/**
 * Deterministic Myers/LCS-style line diff for concise before/after previews.
 */
export function computeLineDiff(before: string, after: string): readonly DiffLine[] {
  const a = before.replace(/\r\n/g, '\n').split('\n');
  const b = after.replace(/\r\n/g, '\n').split('\n');

  if (before === after) {
    return a.map((line, index) => ({
      type: 'same',
      text: line,
      beforeLine: index + 1,
      afterLine: index + 1,
    }));
  }

  const m = a.length;
  const n = b.length;

  // Guard huge inputs with a simple linear fallback
  if (m * n > 40_000) {
    const out: DiffLine[] = [];
    a.forEach((line, idx) => out.push({ type: 'removed', text: line, beforeLine: idx + 1 }));
    b.forEach((line, idx) => out.push({ type: 'added', text: line, afterLine: idx + 1 }));
    return out;
  }

  const dp: number[][] = Array.from({ length: m + 1 }, () => Array<number>(n + 1).fill(0));
  for (let i = m - 1; i >= 0; i -= 1) {
    for (let j = n - 1; j >= 0; j -= 1) {
      if (a[i] === b[j]) {
        dp[i][j] = dp[i + 1][j + 1] + 1;
      } else {
        dp[i][j] = Math.max(dp[i + 1][j], dp[i][j + 1]);
      }
    }
  }

  const diff: DiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < m && j < n) {
    if (a[i] === b[j]) {
      diff.push({ type: 'same', text: a[i], beforeLine: i + 1, afterLine: j + 1 });
      i += 1;
      j += 1;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      diff.push({ type: 'removed', text: a[i], beforeLine: i + 1 });
      i += 1;
    } else {
      diff.push({ type: 'added', text: b[j], afterLine: j + 1 });
      j += 1;
    }
  }
  while (i < m) {
    diff.push({ type: 'removed', text: a[i], beforeLine: i + 1 });
    i += 1;
  }
  while (j < n) {
    diff.push({ type: 'added', text: b[j], afterLine: j + 1 });
    j += 1;
  }

  return diff;
}

/**
 * Executes a CopyQ command rule deterministically on a clip's text and builds a live diff.
 */
export function applyCommandToText(rule: CommandRule, text: string): CommandExecutionResult {
  let output = text;
  let summary = 'No changes required.';
  let suggestedMime: ClipMimeType | undefined;

  switch (rule.kind) {
    case 'redact_secrets': {
      const result = redactText(text);
      output = result.redacted;
      if (result.hasSecrets) {
        const kinds = [...new Set(result.findings.map((f) => f.label))].join(', ');
        summary = `Redacted ${result.findings.length} item${result.findings.length === 1 ? '' : 's'} (${kinds}).`;
        suggestedMime = 'redacted/secret';
      } else {
        summary = 'No secrets or PII detected in clip.';
      }
      break;
    }

    case 'trim_whitespace': {
      const normalized = text
        .replace(/\r\n/g, '\n')
        .split('\n')
        .map((line) => line.replace(/[ \t]+$/g, ''))
        .join('\n')
        .replace(/\n{3,}/g, '\n\n')
        .trim();
      output = normalized;
      summary =
        output !== text
          ? 'Trimmed outer/trailing whitespace and normalized excess blank lines.'
          : 'Whitespace is already clean.';
      break;
    }

    case 'strip_tracking_params': {
      const stripped = stripTrackingParamsFromText(text);
      output = stripped.output;
      summary =
        stripped.removedCount > 0
          ? `Removed ${stripped.removedCount} tracking query parameter${stripped.removedCount === 1 ? '' : 's'}.`
          : 'No URL tracking parameters found.';
      break;
    }

    case 'prettify_json': {
      try {
        const parsed = JSON.parse(text);
        output = JSON.stringify(parsed, null, 2);
        suggestedMime = 'application/json';
        summary =
          output !== text
            ? 'Formatted JSON payload with 2-space indentation.'
            : 'JSON is already cleanly formatted.';
      } catch (cause) {
        const reason = cause instanceof Error ? cause.message : 'Invalid JSON';
        return {
          output: text,
          changed: false,
          summary: `Skipped — clip is not valid JSON (${reason}).`,
          error: `Not valid JSON: ${reason}`,
          diff: computeLineDiff(text, text),
        };
      }
      break;
    }

    case 'bullet_list': {
      const lines = text
        .replace(/\r\n/g, '\n')
        .split('\n')
        .map((line) => line.trim())
        .filter((line) => line.length > 0);
      if (lines.length === 0) {
        output = '';
        summary = 'Clip is empty.';
      } else {
        output = lines
          .map((line) => {
            if (/^[-*+]\s+/.test(line)) return line;
            return `- ${line.replace(/^\d+[.)]\s+/, '')}`;
          })
          .join('\n');
        suggestedMime = 'text/markdown';
        summary =
          output !== text
            ? `Converted ${lines.length} line${lines.length === 1 ? '' : 's'} into a Markdown bullet list.`
            : 'Clip is already a Markdown bullet list.';
      }
      break;
    }

    case 'regex_replace': {
      const pattern = rule.pattern ?? '';
      if (!pattern) {
        return {
          output: text,
          changed: false,
          summary: 'Custom regex pattern is empty.',
          error: 'Pattern cannot be empty.',
          diff: computeLineDiff(text, text),
        };
      }
      const flags = (rule.flags ?? 'g').replace(/[^dgimsuvy]/g, '') || 'g';
      try {
        const regex = new RegExp(pattern, flags);
        output = text.replace(regex, rule.replacement ?? '');
        summary =
          output !== text
            ? `Applied /${pattern}/${flags} replacement.`
            : `Pattern /${pattern}/${flags} did not match.`;
      } catch (cause) {
        const reason = cause instanceof Error ? cause.message : 'Invalid RegExp';
        return {
          output: text,
          changed: false,
          summary: `Invalid regular expression: ${reason}`,
          error: reason,
          diff: computeLineDiff(text, text),
        };
      }
      break;
    }
  }

  return {
    output,
    changed: output !== text,
    summary,
    suggestedMime,
    diff: computeLineDiff(text, output),
  };
}

/**
 * Applies all enabled automatic commands in order to newly captured clipboard text.
 */
export function applyAutomaticCommands(
  commands: readonly CommandRule[],
  text: string,
): {
  readonly output: string;
  readonly appliedRuleNames: readonly string[];
  readonly suggestedMime: ClipMimeType;
} {
  let current = text;
  const appliedRuleNames: string[] = [];
  let suggestedMime: ClipMimeType | undefined;

  for (const rule of commands) {
    if (!rule.enabled || !rule.automatic) continue;
    const res = applyCommandToText(rule, current);
    if (!res.error && res.changed) {
      current = res.output;
      appliedRuleNames.push(rule.name);
      if (res.suggestedMime) {
        suggestedMime = res.suggestedMime;
      }
    }
  }

  return {
    output: current,
    appliedRuleNames,
    suggestedMime: suggestedMime ?? detectClipMime(current),
  };
}

export function createDefaultCommands(): CommandRule[] {
  return [
    {
      id: 'cmd-redact-secrets',
      name: 'Redact Secrets & PII',
      description:
        'Masks API keys (sk-...), AWS keys, GitHub tokens, JWTs, Bearer tokens, password assignments, emails, and phone numbers.',
      enabled: true,
      automatic: false,
      builtIn: true,
      kind: 'redact_secrets',
    },
    {
      id: 'cmd-trim-whitespace',
      name: 'Trim Whitespace',
      description:
        'Removes leading/trailing whitespace, strips trailing spaces per line, and collapses 3+ blank lines.',
      enabled: true,
      automatic: true,
      builtIn: true,
      kind: 'trim_whitespace',
    },
    {
      id: 'cmd-strip-tracking',
      name: 'Strip URL Tracking Params',
      description:
        'Cleans utm_*, fbclid, gclid, mc_cid, igshid, and ref tracking parameters from copied URLs.',
      enabled: true,
      automatic: false,
      builtIn: true,
      kind: 'strip_tracking_params',
    },
    {
      id: 'cmd-prettify-json',
      name: 'Prettify JSON',
      description: 'Formats compact JSON payloads into readable 2-space indented JSON.',
      enabled: true,
      automatic: false,
      builtIn: true,
      kind: 'prettify_json',
    },
    {
      id: 'cmd-bullet-list',
      name: 'Convert to Bullet List',
      description: 'Turns plain multi-line notes or numbered lines into clean Markdown bullets.',
      enabled: true,
      automatic: false,
      builtIn: true,
      kind: 'bullet_list',
    },
    {
      id: 'cmd-custom-normalize-env',
      name: 'Mask Localhost Port to $PORT',
      description: 'Example custom RegExp command replacing http://127.0.0.1:<port> with http://127.0.0.1:$PORT.',
      enabled: true,
      automatic: false,
      builtIn: false,
      kind: 'regex_replace',
      pattern: 'http://127\\.0\\.0\\.1:\\d+',
      flags: 'g',
      replacement: 'http://127.0.0.1:$PORT',
    },
  ];
}

export type ClipMimeType =
  | 'text/plain'
  | 'code/ts'
  | 'text/markdown'
  | 'application/json'
  | 'redacted/secret';

export type SecretKind =
  | 'api_key'
  | 'aws_key'
  | 'github_token'
  | 'jwt'
  | 'private_key'
  | 'bearer_token'
  | 'password_assignment'
  | 'email'
  | 'phone';

export type SecretSeverity = 'high' | 'medium';

export interface SecretFinding {
  readonly kind: SecretKind;
  readonly label: string;
  readonly severity: SecretSeverity;
  readonly match: string;
  readonly maskedPreview: string;
  readonly start: number;
  readonly end: number;
  readonly replacement: string;
}

export interface RedactionResult {
  readonly original: string;
  readonly redacted: string;
  readonly findings: readonly SecretFinding[];
  readonly hasSecrets: boolean;
  readonly hasHighRiskSecrets: boolean;
  readonly countsByKind: Readonly<Record<string, number>>;
}

export type ClipSource = 'clipboard' | 'manual' | 'command' | 'ai-local' | 'import';

export interface ClipItem {
  readonly id: string;
  readonly tabId: string;
  readonly title: string;
  readonly content: string;
  readonly mime: ClipMimeType;
  readonly tags: readonly string[];
  readonly pinned: boolean;
  readonly note: string;
  readonly order: number;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly copiedCount: number;
  readonly source: ClipSource;
}

export interface ClipTab {
  readonly id: string;
  readonly name: string;
  readonly icon?: string;
}

export const PINNED_TAB_ID = '__pinned__';
export const DEFAULT_CLIPBOARD_TAB_ID = 'clipboard';

export type CommandRuleKind =
  | 'redact_secrets'
  | 'trim_whitespace'
  | 'strip_tracking_params'
  | 'prettify_json'
  | 'bullet_list'
  | 'regex_replace';

export interface CommandRule {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly enabled: boolean;
  readonly automatic: boolean;
  readonly builtIn: boolean;
  readonly kind: CommandRuleKind;
  readonly pattern?: string;
  readonly flags?: string;
  readonly replacement?: string;
}

export interface DiffLine {
  readonly type: 'same' | 'removed' | 'added';
  readonly text: string;
  readonly beforeLine?: number;
  readonly afterLine?: number;
}

export interface CommandExecutionResult {
  readonly output: string;
  readonly changed: boolean;
  readonly summary: string;
  readonly error?: string;
  readonly suggestedMime?: ClipMimeType;
  readonly diff: readonly DiffLine[];
}

export interface CopyQVaultState {
  readonly version: 1;
  readonly tabs: readonly ClipTab[];
  readonly clips: readonly ClipItem[];
  readonly commands: readonly CommandRule[];
  readonly autoRedactOnExport: boolean;
  readonly updatedAt: string;
}

export interface CopyQExportBundle {
  readonly format: 'copyq-nimi-vault';
  readonly version: 1;
  readonly exportedAt: string;
  readonly redacted: boolean;
  readonly tabs: readonly ClipTab[];
  readonly clips: readonly ClipItem[];
  readonly commands: readonly CommandRule[];
}

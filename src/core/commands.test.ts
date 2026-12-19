import { describe, expect, it } from 'vitest';
import {
  applyAutomaticCommands,
  applyCommandToText,
  computeLineDiff,
  createDefaultCommands,
} from './commands';
import type { CommandRule } from './types';

describe('CopyQ Programmable Command Rules', () => {
  const defaults = createDefaultCommands();
  const byKind = (kind: CommandRule['kind']): CommandRule => {
    const rule = defaults.find((c) => c.kind === kind);
    if (!rule) throw new Error(`Missing rule ${kind}`);
    return rule;
  };

  it('trims trailing whitespace and collapses excessive blank lines', () => {
    const raw = '  line one   \r\n\r\n\r\n\r\nline two\t\t  \n';
    const res = applyCommandToText(byKind('trim_whitespace'), raw);
    expect(res.changed).toBe(true);
    expect(res.output).toBe('line one\n\nline two');
    expect(res.diff.some((d) => d.type === 'removed')).toBe(true);
    expect(res.diff.some((d) => d.type === 'added')).toBe(true);
  });

  it('strips tracking query parameters from URLs while keeping real params and hash', () => {
    const raw =
      'Docs: https://example.org/docs?utm_source=mail&fbclid=xyz9&page=2&gclid=123#install.';
    const res = applyCommandToText(byKind('strip_tracking_params'), raw);
    expect(res.changed).toBe(true);
    expect(res.output).toBe('Docs: https://example.org/docs?page=2#install.');
  });

  it('prettifies valid JSON and reports a safe error on invalid JSON', () => {
    const valid = applyCommandToText(byKind('prettify_json'), '{"a":1,"b":[2,3]}');
    expect(valid.changed).toBe(true);
    expect(valid.error).toBeUndefined();
    expect(valid.suggestedMime).toBe('application/json');
    expect(valid.output).toBe('{\n  "a": 1,\n  "b": [\n    2,\n    3\n  ]\n}');

    const invalid = applyCommandToText(byKind('prettify_json'), 'not valid json');
    expect(invalid.changed).toBe(false);
    expect(invalid.error).toMatch(/Not valid JSON/i);
    expect(invalid.output).toBe('not valid json');
  });

  it('converts numbered and plain lines to a Markdown bullet list without double-bulleting', () => {
    const raw = '1. First step\n- Already bulleted\nThird step';
    const res = applyCommandToText(byKind('bullet_list'), raw);
    expect(res.changed).toBe(true);
    expect(res.suggestedMime).toBe('text/markdown');
    expect(res.output).toBe('- First step\n- Already bulleted\n- Third step');
  });

  it('executes custom RegExp replace rules and handles invalid patterns gracefully', () => {
    const customRule: CommandRule = {
      id: 'custom-1',
      name: 'Mask ticket IDs',
      description: 'Normalize JIRA ticket numbers',
      enabled: true,
      automatic: false,
      builtIn: false,
      kind: 'regex_replace',
      pattern: 'PROJ-(\\d+)',
      flags: 'g',
      replacement: '#$1',
    };
    const ok = applyCommandToText(customRule, 'Fix PROJ-42 and PROJ-99');
    expect(ok.changed).toBe(true);
    expect(ok.output).toBe('Fix #42 and #99');

    const badRule: CommandRule = { ...customRule, pattern: '[unclosed' };
    const bad = applyCommandToText(badRule, 'Fix PROJ-42');
    expect(bad.changed).toBe(false);
    expect(bad.error).toBeTruthy();
  });

  it('runs only enabled automatic commands on capture and computes clean diffs', () => {
    const res = applyAutomaticCommands(defaults, '  hello world   \n\n\n\nnext line  ');
    expect(res.output).toBe('hello world\n\nnext line');
    expect(res.appliedRuleNames).toContain('Trim Whitespace');

    const diff = computeLineDiff('a\nb\nc', 'a\nx\nc');
    expect(diff).toEqual([
      { type: 'same', text: 'a', beforeLine: 1, afterLine: 1 },
      { type: 'removed', text: 'b', beforeLine: 2 },
      { type: 'added', text: 'x', afterLine: 2 },
      { type: 'same', text: 'c', beforeLine: 3, afterLine: 3 },
    ]);
  });
});

import { describe, expect, it } from 'vitest';
import { ProviderError, type ChatMessage, type ChatOptions, type ChatProvider } from '@/lib/providers/types';
import { LEVELS } from '@/lib/settings/schema';
import { SIMPLIFY_PROMPT_V1, isPromptVersion } from '@/lib/simplify/prompts';
import { buildSimplifyMessages, cleanModelOutput, simplifyParagraph } from '@/lib/simplify/simplify';

function fakeProvider(reply: string, finishReason?: string) {
  const calls: { messages: ChatMessage[]; options?: ChatOptions }[] = [];
  const provider: ChatProvider = {
    id: 'fake',
    label: 'Fake',
    sendsTextOffDevice: false,
    async chat(messages, options) {
      calls.push({ messages, options });
      return {
        text: reply,
        model: 'fake-model',
        usage: { inputTokens: 10, outputTokens: 5 },
        ...(finishReason ? { finishReason } : {}),
      };
    },
  };
  return { provider, calls };
}

describe('SIMPLIFY_PROMPT_V1', () => {
  it('names the level and the language for every level', () => {
    for (const level of LEVELS) {
      const prompt = SIMPLIFY_PROMPT_V1(level, 'nl');
      expect(prompt).toContain(`CEFR level ${level}`);
      expect(prompt).toContain(`Level ${level}`);
      expect(prompt).toContain('Write in Dutch');
    }
  });

  it('knows its versions', () => {
    expect(isPromptVersion('v1')).toBe(true);
    expect(isPromptVersion('v9')).toBe(false);
    expect(isPromptVersion('toString')).toBe(false);
  });
});

describe('buildSimplifyMessages', () => {
  it('puts the instructions in the system message and only the paragraph in the user message', () => {
    const messages = buildSimplifyMessages('Een zin.', { level: 'A2', language: 'nl' });
    expect(messages.map((message) => message.role)).toEqual(['system', 'user']);
    expect(messages[1]?.content).toBe('Een zin.');
  });
});

describe('cleanModelOutput', () => {
  it('removes code fences and wrapping quotes', () => {
    expect(cleanModelOutput('```\nU mag rijden.\n```')).toBe('U mag rijden.');
    expect(cleanModelOutput('"U mag rijden."')).toBe('U mag rijden.');
    expect(cleanModelOutput('“U mag rijden.”')).toBe('U mag rijden.');
  });

  it('keeps quotes that belong to the text', () => {
    const text = '"Ja", zei hij. "Nee", zei zij.';
    expect(cleanModelOutput(text)).toBe(text);
  });
});

describe('simplifyParagraph', () => {
  it('returns the cleaned answer with model, usage and prompt version', async () => {
    const { provider, calls } = fakeProvider('  "U mag vanaf 19 jaar rijden."  ');
    const result = await simplifyParagraph(provider, 'Origineel.', { level: 'B1', language: 'nl' });
    expect(result).toEqual({
      text: 'U mag vanaf 19 jaar rijden.',
      model: 'fake-model',
      promptVersion: 'v1',
      usage: { inputTokens: 10, outputTokens: 5 },
    });
    expect(calls[0]?.options?.temperature).toBe(0.2);
  });

  it('treats an answer cut off at the token limit as an error', async () => {
    const { provider } = fakeProvider('Veel dijken waren te laag. Rijkswaterstaat', 'length');
    await expect(simplifyParagraph(provider, 'Origineel.', { level: 'B1', language: 'nl' })).rejects.toThrow(
      /cut off/,
    );
  });

  it('accepts an answer that finished normally', async () => {
    const { provider } = fakeProvider('U mag rijden.', 'stop');
    const result = await simplifyParagraph(provider, 'Origineel.', { level: 'B1', language: 'nl' });
    expect(result.text).toBe('U mag rijden.');
  });

  it('treats an empty answer as an error', async () => {
    const { provider } = fakeProvider('   ');
    await expect(simplifyParagraph(provider, 'Origineel.', { level: 'B1', language: 'nl' })).rejects.toBeInstanceOf(
      ProviderError,
    );
  });
});

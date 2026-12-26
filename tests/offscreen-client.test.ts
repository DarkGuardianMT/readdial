// The background script's side of the hidden page: a request must survive the
// page being closed at the same moment because its model was unused.

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { closeOffscreen, translateText } from '@/lib/local/offscreen-client';

let open: boolean;
let kind: string;
let createDocument: ReturnType<typeof vi.fn>;
let closeDocument: ReturnType<typeof vi.fn>;
/** What the hidden page does with a request that is not "status". */
let onRequest: () => Promise<unknown>;

beforeEach(() => {
  fakeBrowser.reset();
  open = true;
  kind = 'idle';
  createDocument = vi.fn(async () => void (open = true));
  closeDocument = vi.fn(async () => void (open = false));
  onRequest = async () => ({ ok: true, text: 'Merhaba.' });
  Object.assign(fakeBrowser as object, { offscreen: { createDocument, closeDocument } });
  Object.assign(fakeBrowser.runtime as object, {
    getContexts: async () => (open ? [{}] : []),
    sendMessage: async (message: { type: string }) => {
      if (!open) throw new Error('Could not establish connection. Receiving end does not exist.');
      return message.type === 'status' ? { ok: true, status: { kind } } : onRequest();
    },
  });
});

describe('the hidden page closes while a request is on its way', () => {
  it('opens it again and asks once more', async () => {
    let asked = 0;
    onRequest = async () => {
      if (++asked > 1) return { ok: true, text: 'Merhaba.' };
      await closeOffscreen();
      throw new Error('The message channel closed before a response was received.');
    };
    expect(await translateText('Hallo.', 'nl', 'tr')).toBe('Merhaba.');
    expect(asked).toBe(2);
    expect(createDocument).toHaveBeenCalledTimes(1);
  });

  it('waits for a close that is under way before it asks', async () => {
    let finish: () => void = () => {};
    closeDocument.mockImplementation(() => new Promise<void>((resolve) => (finish = () => ((open = false), resolve()))));
    const closing = closeOffscreen();
    await vi.waitFor(() => expect(closeDocument).toHaveBeenCalled());
    const answer = translateText('Hallo.', 'nl', 'tr');
    finish();
    await closing;
    expect(await answer).toBe('Merhaba.');
    expect(createDocument).toHaveBeenCalledTimes(1);
  });

  it('does not ask twice when the page is still there: the error is its answer', async () => {
    onRequest = vi.fn(async () => ({ ok: false, kind: 'unavailable', message: 'Nee.' }));
    await expect(translateText('Hallo.', 'nl', 'tr')).rejects.toThrow('Nee.');
    expect(onRequest).toHaveBeenCalledTimes(1);
  });

  it('stays open when the model was used again in the meantime', async () => {
    kind = 'loading';
    await closeOffscreen();
    expect(closeDocument).not.toHaveBeenCalled();
    kind = 'idle';
    await closeOffscreen();
    expect(closeDocument).toHaveBeenCalledTimes(1);
  });
});

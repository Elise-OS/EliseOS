// @vitest-environment jsdom

import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useAsk, type Question } from './AskDialog';

describe('useAsk', () => {
  let host: HTMLDivElement;
  let root: Root;
  const answered = vi.fn();
  const sheet = () => document.querySelector<HTMLFormElement>('.ask-sheet');
  const press = (key: string) =>
    act(() => {
      document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
    });

  function Page({ question }: { question: Question }) {
    const { ask, dialog } = useAsk();
    return (
      <>
        <button onClick={() => void ask(question).then(answered)}>Ouvrir</button>
        {dialog}
      </>
    );
  }
  const open = (question: Question) => {
    act(() => root.render(<Page question={question} />));
    const button = host.querySelector('button')!;
    button.focus();
    act(() => button.click());
    return button;
  };

  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    answered.mockClear();
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
  });
  afterEach(() => {
    act(() => root.unmount());
    host.remove();
  });

  it('splits the question from what follows, and starts on the way out', async () => {
    const opener = open({
      text: 'Archiver cette fiche ? Son historique sera conservé.',
      icon: null,
      action: 'Archiver',
      danger: true,
    });
    expect(sheet()?.querySelector('h3')?.textContent).toBe('Archiver cette fiche\u00a0?');
    expect(sheet()?.querySelector('p')?.textContent).toBe('Son historique sera conservé.');
    expect(document.activeElement?.textContent).toBe('Annuler');

    press('Escape');
    await vi.waitFor(() => expect(answered).toHaveBeenCalledExactlyOnceWith(null));
    expect(sheet()).toBeNull();
    expect(document.activeElement).toBe(opener);
  });

  it('waits for a long enough answer before it lets go', async () => {
    open({
      text: 'Réinitialiser le mot de passe',
      about: 'Luc Martin',
      icon: null,
      action: 'Enregistrer',
      field: { label: 'Mot de passe temporaire', minLength: 10 },
    });
    expect(sheet()?.querySelector('h3')?.textContent).toBe('Réinitialiser le mot de passe');
    expect(sheet()?.querySelector('p')?.textContent).toBe('Luc Martin');
    const input = sheet()!.querySelector('input')!;
    expect(document.activeElement).toBe(input);
    const submit = sheet()!.querySelector<HTMLButtonElement>('[type="submit"]')!;
    expect(submit.disabled).toBe(true);

    act(() => {
      Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), 'value')!.set!.call(
        input,
        'un-deux-trois',
      );
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    act(() => submit.click());
    await vi.waitFor(() =>
      expect(answered).toHaveBeenCalledExactlyOnceWith({ value: 'un-deux-trois', other: false }),
    );
  });
});

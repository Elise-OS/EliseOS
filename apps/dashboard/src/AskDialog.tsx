import './ask-dialog.css';
import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import { t } from './i18n';

export interface Question {
  /** A question, then what follows from it: « Archiver cette fiche ? Son historique sera conservé. » */
  text: string;
  /** Whom or what it is about, when the question does not say. */
  about?: string;
  icon: ReactNode;
  action: string;
  /** A second way to say yes, answered as `other`. */
  other?: string;
  danger?: boolean;
  field?: { label: string; minLength: number };
}
type Answer = { value: string; other: boolean } | null;

/** Asks before doing. `ask` answers null when the person changes their mind. */
export function useAsk() {
  const [pending, setPending] = useState<{ question: Question; answer: (a: Answer) => void }>();
  const answer = (value: Answer) => {
    pending?.answer(value);
    setPending(undefined);
  };
  return {
    ask: (question: Question) =>
      new Promise<Answer>((resolve) => setPending({ question, answer: resolve })),
    dialog: pending && (
      <AskDialog key={pending.question.text} question={pending.question} onAnswer={answer} />
    ),
  };
}

function AskDialog({
  question,
  onAnswer,
}: {
  question: Question;
  onAnswer: (answer: Answer) => void;
}) {
  const [value, setValue] = useState('');
  const sheet = useRef<HTMLFormElement>(null);
  const [, title, rest] = /^(.*?\?)?\s*(.*)$/s.exec(question.text)!;
  const heading = title ?? rest!;
  const detail = question.about ?? (title ? rest : '');
  const { field } = question;

  // The page behind waits: the keyboard stays in the question, then goes back where it was.
  const [before] = useState<Element | null>(() => document.activeElement);
  useEffect(
    () => () => {
      if (before instanceof HTMLElement) before.focus({ preventScroll: true });
    },
    [before],
  );
  const keepInside = (event: KeyboardEvent) => {
    event.stopPropagation();
    if (event.key === 'Escape') onAnswer(null);
    if (event.key !== 'Tab') return;
    const stops = Array.from(
      sheet.current!.querySelectorAll<HTMLElement>('button:not(:disabled), input'),
    );
    if (event.shiftKey) stops.reverse();
    if (document.activeElement !== stops[stops.length - 1]) return;
    event.preventDefault();
    stops[0]?.focus();
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    event.stopPropagation();
    if (!field || value.length >= field.minLength) onAnswer({ value, other: false });
  };

  return createPortal(
    <div
      className="ask-backdrop"
      role="presentation"
      onMouseDown={(event) => event.target === event.currentTarget && onAnswer(null)}
      onKeyDown={keepInside}
    >
      <form
        ref={sheet}
        className="ask-sheet"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="ask-title"
        aria-describedby={detail ? 'ask-detail' : undefined}
        noValidate
        onSubmit={submit}
      >
        <span className="ask-icon" aria-hidden="true">
          {question.icon}
        </span>
        <h3 id="ask-title">{heading.replace(/\s\?/, '\u00a0?')}</h3>
        {detail && <p id="ask-detail">{detail}</p>}
        {field && (
          <label className="ask-field">
            <span>{field.label}</span>
            <input
              className="field-input"
              autoFocus
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              value={value}
              onChange={(event) => setValue(event.target.value)}
            />
          </label>
        )}
        <footer>
          <button type="button" className="btn" autoFocus={!field} onClick={() => onAnswer(null)}>
            {t('app.cancel')}
          </button>
          {question.other && (
            <button
              type="button"
              className={`btn${question.danger ? ' btn--danger' : ''}`}
              onClick={() => onAnswer({ value, other: true })}
            >
              {question.other}
            </button>
          )}
          <button
            type="submit"
            className={`btn ${question.danger ? 'btn--danger' : 'btn--primary'}`}
            disabled={field && value.length < field.minLength}
          >
            {question.action}
          </button>
        </footer>
      </form>
    </div>,
    document.body,
  );
}

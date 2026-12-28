/**
 * Questions that need an answer first ("Löschen?"), instead of the browser's own `confirm()` and `prompt()`.
 * A native modal `<dialog>`: it keeps the focus, closes with Escape or the back button, and lies above everything.
 */

import { AnimatePresence, motion } from "motion/react";
import { useEffect, useRef } from "react";
import { FADE, LEAVE, SNAP } from "../lib/motion.ts";
import { atom, useStore } from "../lib/store.ts";

interface Question {
  title: string;
  text?: string;
  /** Label of the button that goes ahead. */
  action: string;
  danger?: boolean;
  /** Asks for a text as well. */
  input?: { label: string; type?: string; minLength?: number; autoComplete?: string };
}

const $question = atom<(Question & { id: number; answer: (v: string | null) => void }) | null>(null);
let nextId = 1;

/** Resolves to the text entered, or null when the question was turned down. */
export const askFor = (question: Question): Promise<string | null> =>
  new Promise((answer) => {
    $question.get()?.answer(null);
    $question.set({ ...question, id: nextId++, answer });
  });

export const ask = async (question: Omit<Question, "input">): Promise<boolean> => (await askFor(question)) !== null;

type Asked = NonNullable<ReturnType<typeof $question.get>>;

function Dialog({ q }: { q: Asked }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const done = (value: string | null) => {
    q.answer(value);
    if ($question.get()?.id === q.id) $question.set(null);
  };
  useEffect(() => {
    const el = dialog.current!;
    if (!el.open) el.showModal();
    // Something that cannot be undone needs more than a reflexive Enter.
    el.querySelector<HTMLElement>(q.input ? "input" : q.danger ? "button" : "[type=submit]")?.focus();
    return () => el.close();
  }, []);
  return (
    <motion.dialog ref={dialog} className="ask" aria-labelledby="ask-title" initial="closed" animate="open" exit="closed" onCancel={(e) => (e.preventDefault(), done(null))}>
      <motion.div className="backdrop" variants={{ closed: { opacity: 0 }, open: { opacity: 1 } }} transition={FADE} onClick={() => done(null)} />
      <motion.form
        className="ask-box"
        variants={{ closed: { opacity: 0, scale: 0.94, transition: LEAVE }, open: { opacity: 1, scale: 1, transition: SNAP } }}
        onSubmit={(e) => {
          e.preventDefault();
          done(String(new FormData(e.currentTarget).get("value") ?? ""));
        }}
      >
        <h2 id="ask-title">{q.title}</h2>
        {q.text ? <p>{q.text}</p> : null}
        {q.input ? (
          <label className="ask-field">
            <span>{q.input.label}</span>
            <input name="value" type={q.input.type ?? "text"} minLength={q.input.minLength} autoComplete={q.input.autoComplete ?? "off"} required />
          </label>
        ) : null}
        <div className="ask-actions">
          <button type="button" className="btn ghost" onClick={() => done(null)}>
            Abbrechen
          </button>
          <button type="submit" className={`btn ${q.danger ? "danger" : "primary"}`}>
            {q.action}
          </button>
        </div>
      </motion.form>
    </motion.dialog>
  );
}

export function DialogHost() {
  const q = useStore($question);
  return <AnimatePresence>{q ? <Dialog q={q} key={q.id} /> : null}</AnimatePresence>;
}

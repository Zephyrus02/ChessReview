import { NOTE_TAGS, type Note } from "@chess/core";
import { useState } from "react";

/** Why you played a move. Over many games, Insights shows which reasons go wrong. */
export function NoteBox({ note, onSave }: { note: Note | undefined; onSave: (note: Note | undefined) => void }) {
  const [open, setOpen] = useState(false);
  if (!open && !note) {
    return (
      <button className="mt-2 block cursor-pointer text-ground/60 underline hover:text-ground" onClick={() => setOpen(true)}>
        Note why you played this
      </button>
    );
  }
  return (
    <div className="mt-2 flex flex-wrap gap-1.5">
      <select
        className="field py-1 text-ink" aria-label="Reason for the move" value={note?.tag ?? ""}
        onChange={(e) => onSave(e.target.value ? { tag: e.target.value as Note["tag"], text: note?.text ?? "" } : undefined)}
      >
        <option value="">Choose a reason</option>
        {NOTE_TAGS.map((tag) => <option key={tag}>{tag}</option>)}
      </select>
      {note && (
        <input
          className="field min-w-0 flex-1 py-1 text-ink" aria-label="Your note" placeholder="In your own words (optional)" maxLength={500}
          value={note.text} onChange={(e) => onSave({ ...note, text: e.target.value })}
        />
      )}
    </div>
  );
}

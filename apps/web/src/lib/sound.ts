/** Move sounds from public/sounds (see the licence there). */
const FILES = ["move", "capture", "check", "victory", "defeat", "draw", "confirmation"] as const;
export type Sound = (typeof FILES)[number] | "castle" | "checkmate";

let context: AudioContext | null = null;
const buffers = new Map<string, Promise<AudioBuffer>>();

export const soundOn = () => localStorage.getItem("muted") !== "yes";
export const setSound = (on: boolean) => localStorage.setItem("muted", on ? "no" : "yes");

function audio(): AudioContext {
  if (!context) {
    context = new AudioContext();
    for (const name of FILES) {
      const buffer = fetch(`/sounds/${name}.mp3`)
        .then((r) => r.arrayBuffer())
        .then((data) => context!.decodeAudioData(data));
      buffer.catch(() => buffers.delete(name)); // a missing sound must not break the page
      buffers.set(name, buffer);
    }
  }
  return context;
}

/** Browsers only allow audio after a click or key press, so unlock and preload then. */
export function prepareSound(): () => void {
  const unlock = () => void audio().resume();
  window.addEventListener("pointerdown", unlock);
  window.addEventListener("keydown", unlock);
  return () => {
    window.removeEventListener("pointerdown", unlock);
    window.removeEventListener("keydown", unlock);
  };
}

export function play(sound: Sound, delay = 0) {
  if (!soundOn()) return;
  const ctx = audio();
  void ctx.resume();
  // The set has no castling or checkmate file: two knocks for castling, a double check for mate.
  const parts: [string, number][] =
    sound === "castle" ? [["move", 0], ["move", 0.14]]
    : sound === "checkmate" ? [["check", 0], ["check", 0.18]]
    : [[sound, 0]];
  for (const [name, offset] of parts) {
    void buffers.get(name)?.then((buffer) => {
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.connect(ctx.destination);
      source.start(ctx.currentTime + delay + offset);
    }).catch(() => {});
  }
}

/** The sound for a move, from its standard notation. The most important event wins. */
export function soundFor(san: string): Sound {
  if (san.endsWith("#")) return "checkmate";
  if (san.endsWith("+")) return "check";
  if (san.startsWith("O-O")) return "castle";
  if (san.includes("=")) return "confirmation";
  return san.includes("x") ? "capture" : "move";
}

/**
 * Listen to a Tale (SPEC.md FR-TALE-06): the browser's Web Speech API,
 * preferring en-CA, then en-GB, then en-US, then the default voice; rate 0.95.
 */
export const SPEECH_RATE = 0.95;
const PREFERRED_LANGS = ["en-CA", "en-GB", "en-US"] as const;

export function speechSupported(): boolean {
  return typeof window !== "undefined" && "speechSynthesis" in window;
}

/** The best available voice, or null for the default. */
export function pickVoice(voices: readonly SpeechSynthesisVoice[]): SpeechSynthesisVoice | null {
  for (const lang of PREFERRED_LANGS) {
    const voice = voices.find((candidate) => candidate.lang.replace("_", "-") === lang);
    if (voice) return voice;
  }
  return null;
}

/** Start reading `text`; `onEnd` runs when it finishes or is stopped. */
export function speak(text: string, onEnd: () => void): void {
  const synth = window.speechSynthesis;
  synth.cancel();
  const utterance = new SpeechSynthesisUtterance(text);
  const voice = pickVoice(synth.getVoices());
  if (voice) utterance.voice = voice;
  utterance.lang = voice?.lang ?? "en-CA";
  utterance.rate = SPEECH_RATE;
  utterance.onend = onEnd;
  utterance.onerror = onEnd;
  synth.speak(utterance);
}

export function pauseSpeech(): void {
  window.speechSynthesis.pause();
}

export function resumeSpeech(): void {
  window.speechSynthesis.resume();
}

/** Safe to call at any time, including on unmount after the API went away. */
export function stopSpeech(): void {
  if (speechSupported()) window.speechSynthesis?.cancel();
}

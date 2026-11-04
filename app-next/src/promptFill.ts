// A prompt's placeholder takes the person's text once, literally. Only something that
// clearly says "put your text here" counts: most brackets and braces in a prompt are
// JSON, LaTeX or citations. With no such placeholder, or more than one, the text goes
// at the end, so nothing is silently dropped or put in the wrong place.
const PLACEHOLDER = /\[[^\]\n]*(?:粘贴|在此|paste|insert here|your text)[^\]\n]*\]|\{\{?\s*(?:input|text|content)\s*\}?\}/gi;

export type FilledPrompt = { text: string; replaced: boolean };

export function fillPrompt(prompt: string, input: string): FilledPrompt {
  const content = input.trim();
  if (!content) return { text: prompt, replaced: false };
  const found = prompt.match(PLACEHOLDER) ?? [];
  if (found.length === 1) {
    // A function replacer: `$` in the person's text stays as typed.
    return { text: prompt.replace(found[0], () => content), replaced: true };
  }
  return { text: `${prompt.trimEnd()}\n\n${content}`, replaced: false };
}

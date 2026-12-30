export type CopyState = "idle" | "copied" | "failed";

/**
 * Copy text with the async Clipboard API. Resolves to the state the copy
 * button shows: "failed" when the API is missing (insecure context, old
 * browser) or the browser refuses the write.
 */
export async function copyText(
  text: string,
  clipboard: Pick<Clipboard, "writeText"> | undefined = globalThis.navigator?.clipboard,
): Promise<Exclude<CopyState, "idle">> {
  if (clipboard === undefined) return "failed";
  try {
    await clipboard.writeText(text);
    return "copied";
  } catch {
    return "failed";
  }
}

/** What the button says, and what a screen reader hears, for each state. */
export function copyLabels(label: string, state: CopyState): { text: string; announce: string } {
  switch (state) {
    case "copied":
      return { text: "Copied", announce: `${label} copied to the clipboard` };
    case "failed":
      return { text: "Copy failed", announce: `Could not copy ${label}; select the text instead` };
    default:
      return { text: "Copy", announce: "" };
  }
}

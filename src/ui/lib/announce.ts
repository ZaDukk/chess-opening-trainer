/** One polite live region for the whole app. Screens call `announce` from event handlers. */
type Listener = (text: string) => void;
let listener: Listener | null = null;
export const onAnnounce = (next: Listener | null) => {
  listener = next;
};
export const announce = (text: string) => listener?.(text);

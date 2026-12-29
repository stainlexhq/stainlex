const copiedText = 'Copied';

/** How long the button says that it has copied. */
const copiedForMs = 2000;

/**
 * Shows the button that copies the text before it.
 *
 * @param button - the button.
 */
export function enableCopying(button: HTMLElement): void {
  const usualText = button.textContent;
  const copy = async (): Promise<void> => {
    await navigator.clipboard.writeText(button.previousElementSibling?.textContent ?? '');
    button.textContent = copiedText;
    setTimeout(() => {
      button.textContent = usualText;
    }, copiedForMs);
  };
  // A page that came without https has no clipboard.
  button.hidden = !isSecureContext;
  button.addEventListener('click', () => void copy());
}

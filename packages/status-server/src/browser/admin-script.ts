import { enableIncidentPreview } from './incident-preview.js';

/**
 * The admin's script (F50, look guide §2). Every form works without it: it only shows sooner what a press will do.
 */
document.querySelectorAll<HTMLFormElement>('form[data-incident]').forEach(enableIncidentPreview);

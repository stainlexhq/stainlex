import type { Route } from './interfaces/i-route.js';
import type { ISettingsScreenTools } from './interfaces/i-settings-screen.js';
import { SettingsContentService } from './services/settings-content.service.js';
import { SettingsFormService } from './services/settings-form.service.js';
import { SettingsPreviewService } from './services/settings-preview.service.js';
import { SettingsReadingService } from './services/settings-reading.service.js';
import { SettingsScreenService } from './services/settings-screen.service.js';

/**
 * Builds the screen "Look and settings" with its preview (F50, design appendix §D, screen 8).
 *
 * @param tools - what it works with.
 * @returns its lines for the route table.
 */
export function createSettingsRoutes(tools: ISettingsScreenTools): readonly Route[] {
  const previews = new SettingsPreviewService(tools);
  const content = new SettingsContentService(tools, new SettingsFormService(tools), previews);
  return [
    ...new SettingsScreenService(tools, content, new SettingsReadingService(tools)).buildRoutes(),
    ...previews.buildRoutes(),
  ];
}

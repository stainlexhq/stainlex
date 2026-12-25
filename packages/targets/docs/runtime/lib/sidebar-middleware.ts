import { defineRouteMiddleware } from '@astrojs/starlight/route-data';

import { listLanguageSearchTags } from './languages.js';
import { options } from './runtime-options.js';
import { sdk } from './sdk.js';
import { applyApiSidebar } from './sidebar.js';

/**
 * Starlight route middleware: puts the API reference group in every page's sidebar, and on a reference page
 * replaces its language links with the current language's tree. Any other page is a guide, which search finds in every
 * language.
 */
export const onRequest = defineRouteMiddleware((context) => {
  const route = context.locals.starlightRoute;
  const outcome = applyApiSidebar(
    route.sidebar,
    sdk,
    options.basePath,
    import.meta.env.BASE_URL,
    context.url.pathname,
    options.trailingSlash !== 'never',
  );
  route.sidebar = outcome.sidebar;
  if (outcome.pagination === undefined) {
    route.head.push(...listLanguageSearchTags(sdk.docs.languages));
  } else {
    route.pagination = outcome.pagination;
  }
});

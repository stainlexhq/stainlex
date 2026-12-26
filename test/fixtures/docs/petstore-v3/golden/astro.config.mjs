import starlight from '@astrojs/starlight';
import { defineConfig, passthroughImageService } from 'astro/config';

import { stainlexDocs } from './src/stainlex/index.ts';

// Astro sends usage data unless this is set. Delete the line to allow it.
process.env.ASTRO_TELEMETRY_DISABLED ??= '1';

// This file is yours: stainlex wrote it once and never changes it.
export default defineConfig({
  // The address the site is served from, and its path when that is not the root:
  // site: 'https://docs.example.com',
  // base: '/docs',

  // Serves images as they are, so the site needs no image library.
  image: { service: passthroughImageService() },
  integrations: [
    starlight({
      title: "petstore",
      // The API reference, at /api. Options: basePath (default '/api') and llmsTxt (default true).
      plugins: [stainlexDocs()],
      // With no sidebar, every guide and the API reference are listed. To choose the order, list your
      // own entries; the last one here stands for the API reference:
      // sidebar: ['index', { label: 'stainlex:api', link: '/' }],
    }),
  ],
});

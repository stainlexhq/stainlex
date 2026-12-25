import starlight from '@astrojs/starlight';
import { defineConfig, passthroughImageService } from 'astro/config';

import spikePlugin from './spike-plugin.mjs';

// The spike site of M20 task 1541: Starlight under `base: '/docs'`, no `sharp`, one plugin that adds a route.
export default defineConfig({
  base: '/docs',
  image: { service: passthroughImageService() },
  integrations: [
    starlight({ title: 'Spike', plugins: [spikePlugin()], sidebar: [{ label: 'Guides', items: [{ slug: 'guide' }] }] }),
  ],
});

// A Starlight plugin: `config:setup` appends a sidebar group and injects a route rendered by `StarlightPage`.
export default function spikePlugin() {
  return {
    name: 'spike-plugin',
    hooks: {
      'config:setup': ({ addIntegration, config, updateConfig }) => {
        updateConfig({ sidebar: [...(config.sidebar ?? []), { label: 'API', items: [{ label: 'Pets', link: '/api/pets/' }] }] });
        addIntegration({
          name: 'spike-routes',
          hooks: {
            'astro:config:setup': ({ injectRoute }) => {
              injectRoute({ pattern: '/api/pets', entrypoint: './src/routes/pets.astro' });
            },
          },
        });
      },
    },
  };
}

import { readdir } from 'node:fs/promises';

export async function discoverPlugins() {
  const directory = new URL('./plugins/', import.meta.url);
  const entries = await readdir(directory, { withFileTypes: true });
  const files = entries
    .filter((entry) => entry.isFile() && entry.name.endsWith('.js'))
    .map((entry) => entry.name)
    .sort();
  const plugins = await Promise.all(
    files.map(async (file) => {
      const module = await import(new URL(file, directory));
      const plugin = module.default;
      if (
        !plugin ||
        typeof plugin.name !== 'string' ||
        !/^[a-z][a-z0-9-]*$/.test(plugin.name) ||
        !Array.isArray(plugin.help) ||
        !plugin.help.every((item) => typeof item === 'string') ||
        typeof plugin.register !== 'function'
      ) {
        throw new Error(`Invalid plugin definition in src/plugins/${file}`);
      }
      return plugin;
    }),
  );

  const names = new Set();
  for (const plugin of plugins) {
    if (names.has(plugin.name)) {
      throw new Error(`Duplicate plugin name: ${plugin.name}`);
    }
    names.add(plugin.name);
  }
  return plugins;
}

export function selectPlugins(plugins, configuredNames = '') {
  const names = configuredNames
    .split(',')
    .map((name) => name.trim())
    .filter(Boolean);
  if (names.length === 0) return plugins;
  if (names.includes('none')) {
    if (names.length !== 1) {
      throw new Error('ENABLED_PLUGINS cannot combine "none" with plugin names');
    }
    return [];
  }

  const availableNames = new Set(plugins.map((plugin) => plugin.name));
  const unknownNames = names.filter((name) => !availableNames.has(name));
  if (unknownNames.length > 0) {
    throw new Error(`Unknown plugin(s) in ENABLED_PLUGINS: ${unknownNames.join(', ')}`);
  }
  if (new Set(names).size !== names.length) {
    throw new Error('ENABLED_PLUGINS contains a duplicate plugin name');
  }

  return plugins.filter((plugin) => names.includes(plugin.name));
}

export async function registerPlugins(bot, plugins, context) {
  const helpText = [
    plugins.some((plugin) => plugin.name === 'gemini')
      ? "Hello! I'm a telechatbot1. I am powered by Google Gemini."
      : "Hello! I'm a telechatbot1.",
    ...(plugins.some((plugin) => plugin.name === 'gemini')
      ? ['', 'Send me a message, photo, or video, then choose whether to send it to Gemini.']
      : []),
    ...plugins.flatMap((plugin) => plugin.help),
  ].join('\n');
  const pluginContext = { ...context, helpText };

  for (const plugin of plugins) {
    await plugin.register(bot, pluginContext);
  }
}

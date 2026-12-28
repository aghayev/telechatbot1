import assert from 'node:assert/strict';
import test from 'node:test';
import { discoverPlugins, registerPlugins, selectPlugins } from '../src/plugin-loader.js';

test('discovers all plugins and enables them by default', async () => {
  const plugins = await discoverPlugins();

  assert.deepEqual(plugins.map((plugin) => plugin.name), [
    'core',
    'gemini',
    'isa',
    'sipgate',
  ]);
  assert.deepEqual(selectPlugins(plugins).map((plugin) => plugin.name), [
    'core',
    'gemini',
    'isa',
    'sipgate',
  ]);
});

test('selects configured plugins and rejects invalid configuration', async () => {
  const plugins = await discoverPlugins();

  assert.deepEqual(selectPlugins(plugins, 'core, isa').map((plugin) => plugin.name), [
    'core',
    'isa',
  ]);
  assert.deepEqual(selectPlugins(plugins, 'none'), []);
  assert.throws(() => selectPlugins(plugins, 'missing'), /Unknown plugin/);
  assert.throws(() => selectPlugins(plugins, 'core,core'), /duplicate plugin name/);
});

test('help contains commands only from enabled plugins', async () => {
  const plugins = await discoverPlugins();
  const enabled = selectPlugins(plugins, 'core,isa');
  const commands = new Map();
  const bot = {
    command: (name, handler) => commands.set(name, handler),
    hears: () => {},
    on: () => {},
  };
  const replies = [];

  await registerPlugins(bot, enabled, {
    conversations: new Map(),
    model: 'test-model',
    requireAllowed: async () => true,
  });
  await commands.get('help')({ reply: async (message) => replies.push(message) });

  assert.match(replies[0], /\/isa left/);
  assert.doesNotMatch(replies[0], /\/sipgate bal/);
});

test('ISA plugin calculates combined remaining allowance', async () => {
  const isa = (await discoverPlugins()).find((plugin) => plugin.name === 'isa');
  let handler;
  const replies = [];
  const bot = {
    hears: (_pattern, callback) => { handler = callback; },
  };

  await isa.register(bot, { requireAllowed: async () => true });
  await handler({
    match: ['/ISA@my_bot LEFT 16652.90 14647.55', 'LEFT 16652.90 14647.55'],
    reply: async (message) => replies.push(message),
  });

  assert.match(replies[0], /£11,300\.45/);
});

test('Sipgate plugin returns usage for an unsupported action without calling the API', async () => {
  const sipgate = (await discoverPlugins()).find((plugin) => plugin.name === 'sipgate');
  let handler;
  const replies = [];
  const bot = {
    hears: (_pattern, callback) => { handler = callback; },
  };

  await sipgate.register(bot, { requireAllowed: async () => true });
  await handler({
    match: ['/sipgate balance', 'balance'],
    reply: async (message) => replies.push(message),
  });

  assert.deepEqual(replies, ['Usage: /sipgate bal']);
});

test('Gemini plugin replies to text and saves the response', async () => {
  const gemini = (await discoverPlugins()).find((plugin) => plugin.name === 'gemini');
  const conversations = new Map();
  const replies = [];
  let handler;
  const bot = {
    on: (_filter, callback) => { handler = callback; },
  };

  await gemini.register(bot, {
    ai: {
      models: {
        generateContent: async ({ model, contents }) => {
          assert.equal(model, 'test-model');
          assert.deepEqual(contents, [{ role: 'user', parts: [{ text: 'hello' }] }]);
          return { text: 'Hi there!' };
        },
      },
    },
    busyChats: new Set(),
    conversations,
    getHistory: (chatId) => {
      if (!conversations.has(chatId)) conversations.set(chatId, []);
      return conversations.get(chatId);
    },
    historyLimit: 12,
    model: 'test-model',
    requireAllowed: async () => true,
  });
  await handler({
    chat: { id: 42 },
    message: { text: 'hello' },
    reply: async (message) => replies.push(message),
    replyWithChatAction: async () => {},
  });

  assert.deepEqual(replies, ['Hi there!']);
  assert.equal(conversations.get(42).length, 2);
});

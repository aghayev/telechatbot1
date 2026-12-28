import assert from 'node:assert/strict';
import test from 'node:test';
import { discoverPlugins, registerPlugins, selectPlugins } from '../src/plugin-loader.js';

test('discovers built-in plugins and enables all by default', async () => {
  const plugins = await discoverPlugins();

  assert.deepEqual(
    plugins.map((plugin) => plugin.name),
    ['core', 'gemini', 'isa', 'sipgate'],
  );
  assert.deepEqual(selectPlugins(plugins).map((plugin) => plugin.name), [
    'core',
    'gemini',
    'isa',
    'sipgate',
  ]);
});

test('selects requested plugins and rejects invalid configuration', async () => {
  const plugins = await discoverPlugins();

  assert.deepEqual(selectPlugins(plugins, 'core, isa').map((plugin) => plugin.name), [
    'core',
    'isa',
  ]);
  assert.deepEqual(selectPlugins(plugins, 'none'), []);
  assert.throws(() => selectPlugins(plugins, 'missing'), /Unknown plugin/);
  assert.throws(() => selectPlugins(plugins, 'core,core'), /duplicate plugin name/);
});

test('help lists only commands from enabled plugins', async () => {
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

test('ISA plugin calculates the combined allowance', async () => {
  const isa = (await discoverPlugins()).find((plugin) => plugin.name === 'isa');
  let handler;
  const replies = [];
  const bot = {
    command: (_name, callback) => { handler = callback; },
    on: () => {},
  };

  await isa.register(bot, { requireAllowed: async () => true });
  await handler({
    match: 'left 16652.90 14647.55',
    message: { text: '/isa@my_telechatbot left 16652.90 14647.55' },
    reply: async (message) => replies.push(message),
  });

  assert.match(replies[0], /£11,300\.45/);
});

test('Sipgate plugin registers a command and rejects unsupported arguments', async () => {
  const sipgate = (await discoverPlugins()).find((plugin) => plugin.name === 'sipgate');
  let handler;
  const replies = [];
  const bot = {
    command: (_name, callback) => { handler = callback; },
  };

  await sipgate.register(bot, { requireAllowed: async () => true });
  await handler({
    match: 'balance',
    reply: async (message) => replies.push(message),
  });

  assert.deepEqual(replies, ['Usage: /sipgate bal']);
});

test('Gemini plugin passes conversation history and saves the response', async () => {
  const gemini = (await discoverPlugins()).find((plugin) => plugin.name === 'gemini');
  const conversations = new Map();
  const handlers = new Map();
  const replies = [];
  let generateCalls = 0;
  const bot = {
    command: () => {},
    hears: () => {},
    on: (_filter, callback) => { handlers.set('message', callback); },
    callbackQuery: (name, callback) => { handlers.set(name, callback); },
  };
  const context = {
    ai: {
      models: {
        generateContent: async ({ model, contents }) => {
          generateCalls += 1;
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
    downloadTelegramFile: async () => Buffer.from(''),
  };

  await gemini.register(bot, context);
  await handlers.get('message')({
    chat: { id: 42 },
    message: { message_id: 1, text: 'hello' },
    reply: async (message, options) => replies.push({ message, options }),
    replyWithChatAction: async () => {},
  });

  assert.equal(generateCalls, 0);
  assert.equal(replies.length, 1);
  assert.deepEqual(replies[0].options.reply_markup.inline_keyboard[0].map((button) => button.text), [
    'To Gemini',
    'Delete',
  ]);

  await handlers.get('message')({
    chat: { id: 42 },
    message: { message_id: 5, text: 'https://example.com/article' },
    reply: async (message, options) => replies.push({ message, options }),
  });
  assert.equal(
    replies[1].options.reply_markup.inline_keyboard[0][0].text,
    'To Gemini',
  );
  assert.equal(generateCalls, 0);

  await handlers.get('message')({
    chat: { id: 42 },
    message: { message_id: 6, sticker: { emoji: '🙂' } },
    reply: async (message, options) => replies.push({ message, options }),
  });
  assert.deepEqual(
    replies[2].options.reply_markup.inline_keyboard[0].map((button) => button.text),
    ['To Gemini', 'Delete'],
  );

  await handlers.get('gemini:ask')({
    callbackQuery: {
      message: {
        chat: { id: 42, type: 'private' },
        message_id: 2,
        reply_to_message: { message_id: 1, from: { id: 7 }, text: 'hello' },
      },
    },
    from: { id: 7 },
    answerCallbackQuery: async () => {},
    api: { editMessageReplyMarkup: async () => {} },
    reply: async (message) => replies.push(message),
    replyWithChatAction: async () => {},
  });

  assert.equal(replies[3], 'Hi there!');
  assert.equal(conversations.get(42).length, 2);
});

test('Gemini downloads and sends a photo only after its button is clicked', async () => {
  const gemini = (await discoverPlugins()).find((plugin) => plugin.name === 'gemini');
  const handlers = new Map();
  let downloadCalls = 0;
  let generateCalls = 0;
  let promptOptions;
  const bot = {
    on: (_filter, callback) => { handlers.set('message', callback); },
    callbackQuery: (name, callback) => { handlers.set(name, callback); },
  };

  await gemini.register(bot, {
    ai: {
      models: {
        generateContent: async ({ contents }) => {
          generateCalls += 1;
          assert.deepEqual(contents[0].parts, [
            { text: 'What is in this picture?' },
            { inlineData: { mimeType: 'image/jpeg', data: 'aW1hZ2U=' } },
          ]);
          return { text: 'A picture.' };
        },
      },
    },
    busyChats: new Set(),
    conversations: new Map(),
    downloadTelegramFile: async () => {
      downloadCalls += 1;
      return Buffer.from('image');
    },
    getHistory: () => [],
    historyLimit: 12,
    model: 'test-model',
    requireAllowed: async () => true,
  });

  await handlers.get('message')({
    message: {
      message_id: 3,
      photo: [{ file_id: 'photo-id' }],
      caption: 'What is in this picture?',
    },
    reply: async (_text, options) => { promptOptions = options; },
  });

  assert.equal(downloadCalls, 0);
  assert.equal(generateCalls, 0);
  assert.deepEqual(
    promptOptions.reply_markup.inline_keyboard[0].map((button) => button.text),
    ['To Gemini', 'Delete'],
  );

  await handlers.get('gemini:ask')({
    callbackQuery: {
      message: {
        chat: { id: 42, type: 'private' },
        message_id: 4,
        reply_to_message: {
          message_id: 3,
          from: { id: 7 },
          photo: [{ file_id: 'photo-id' }],
          caption: 'What is in this picture?',
        },
      },
    },
    from: { id: 7 },
    answerCallbackQuery: async () => {},
    api: { editMessageReplyMarkup: async () => {} },
    reply: async () => {},
    replyWithChatAction: async () => {},
  });

  assert.equal(downloadCalls, 1);
  assert.equal(generateCalls, 1);
});

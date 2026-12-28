import 'dotenv/config';
import express from 'express';
import { Bot, webhookCallback } from 'grammy';
import { GoogleGenAI } from '@google/genai';
import { randomBytes } from 'node:crypto';
import { discoverPlugins, registerPlugins, selectPlugins } from './plugin-loader.js';
import { MediaError } from './plugins/gemini.js';

async function start() {
  const plugins = await discoverPlugins();
  const activePlugins = selectPlugins(plugins, process.env.ENABLED_PLUGINS);
  const required = ['TELEGRAM_BOT_TOKEN', 'PUBLIC_URL'];
  if (activePlugins.some((plugin) => plugin.name === 'gemini')) {
    required.push('GEMINI_API_KEY');
  }

  for (const name of required) {
    if (!process.env[name]) {
      console.error(`Missing ${name}. Configure the environment variable in Hostinger.`);
      process.exit(1);
    }
  }

  const publicUrl = process.env.PUBLIC_URL.replace(/\/+$/, '');
  const webhookPath = '/telegram/webhook';
  const webhookSecret = process.env.WEBHOOK_SECRET || randomBytes(32).toString('hex');
  const model = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';
  const historyLimit = Math.max(2, Number.parseInt(process.env.HISTORY_MESSAGES || '12', 10));
  const allowedIds = new Set(
    (process.env.ALLOWED_TELEGRAM_USER_IDS || '')
      .split(',')
      .map((value) => value.trim())
      .filter(Boolean),
  );

  const bot = new Bot(process.env.TELEGRAM_BOT_TOKEN);
  const ai = activePlugins.some((plugin) => plugin.name === 'gemini')
    ? new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY })
    : undefined;
  const app = express();

  async function downloadTelegramFile(fileId) {
    const file = await bot.api.getFile(fileId);
    if (!file.file_path) throw new Error('Telegram did not provide a path for the requested media.');
    if (file.file_size > 20 * 1024 * 1024) throw new MediaError();

    const response = await fetch(
      `https://api.telegram.org/file/bot${process.env.TELEGRAM_BOT_TOKEN}/${file.file_path}`,
    );
    if (!response.ok) {
      throw new Error(`Telegram media download failed with status ${response.status}.`);
    }

    return Buffer.from(await response.arrayBuffer());
  }

  // In-memory history is suitable for a demo; it resets when the app restarts.
  const conversations = new Map();
  const busyChats = new Set();

  function getHistory(chatId) {
    if (!conversations.has(chatId)) conversations.set(chatId, []);
    return conversations.get(chatId);
  }

  async function requireAllowed(ctx) {
    if (allowedIds.size === 0 || allowedIds.has(String(ctx.from?.id))) return true;
    if (ctx.callbackQuery) {
      await ctx.answerCallbackQuery({ text: 'Sorry, this bot is private.', show_alert: true });
    } else {
      await ctx.reply('Sorry, this bot is private.');
    }
    return false;
  }

  await registerPlugins(bot, activePlugins, {
    ai,
    busyChats,
    conversations,
    downloadTelegramFile,
    getHistory,
    historyLimit,
    model,
    requireAllowed,
  });

  bot.catch((error) => {
    console.error('Telegram bot error:', error);
  });

  // Health check endpoint for deployment monitoring.
  app.get('/', (_req, res) => {
    res.status(200).send('Telechatbot1 is running.');
  });

  // grammY's Express webhook middleware validates Telegram's secret-token header.
  app.use(express.json());
  app.use(webhookPath, webhookCallback(bot, 'express', {
    secretToken: webhookSecret,
  }));

  const port = Number.parseInt(process.env.PORT || '3000', 10);

  const server = app.listen(port, '0.0.0.0', async () => {
    try {
      await bot.api.setWebhook(`${publicUrl}${webhookPath}`, {
        secret_token: webhookSecret,
        allowed_updates: ['message', 'callback_query'],
        drop_pending_updates: true,
      });
      console.log(`Webhook configured: ${publicUrl}${webhookPath}`);
      console.log(`Telegram bot listening on port ${port}; plugins: ${activePlugins.map((plugin) => plugin.name).join(', ') || 'none'}`);
    } catch (error) {
      console.error('Could not configure Telegram webhook:', error);
      server.close(() => process.exit(1));
    }
  });

  function shutdown(signal) {
    console.log(`${signal} received; shutting down.`);
    server.close(() => process.exit(0));
  }

  process.once('SIGTERM', () => shutdown('SIGTERM'));
  process.once('SIGINT', () => shutdown('SIGINT'));
}

start().catch((error) => {
  console.error('Application startup failed:', error);
  process.exitCode = 1;
});

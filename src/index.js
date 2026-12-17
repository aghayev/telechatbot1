import 'dotenv/config';
import express from 'express';
import { Bot, webhookCallback } from 'grammy';
import { GoogleGenAI } from '@google/genai';
import { randomBytes } from 'node:crypto';

const required = ['TELEGRAM_BOT_TOKEN', 'GEMINI_API_KEY', 'PUBLIC_URL'];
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
const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
const app = express();

// In-memory history is suitable for a demo; it resets when the app restarts.
const conversations = new Map();
const busyChats = new Set();

function isAllowed(ctx) {
  return allowedIds.size === 0 || allowedIds.has(String(ctx.from?.id));
}

function getHistory(chatId) {
  if (!conversations.has(chatId)) conversations.set(chatId, []);
  return conversations.get(chatId);
}

bot.command('start', async (ctx) => {
  if (!isAllowed(ctx)) return ctx.reply('Sorry, this bot is private.');
  await ctx.reply(
    "Hello! I'm a demo AI bot powered by Google Gemini.\\n\\n" +
    "Send me a message to start chatting.\\n" +
    "/reset — clear this conversation\\n" +
    "/model — show the configured model",
  );
});

bot.command('reset', async (ctx) => {
  if (!isAllowed(ctx)) return ctx.reply('Sorry, this bot is private.');
  conversations.delete(ctx.chat.id);
  await ctx.reply('Conversation history cleared.');
});

bot.command('model', async (ctx) => {
  if (!isAllowed(ctx)) return ctx.reply('Sorry, this bot is private.');
  await ctx.reply(`Current model: ${model}`);
});

bot.on('message:text', async (ctx) => {
  if (!isAllowed(ctx)) {
    await ctx.reply('Sorry, this bot is private.');
    return;
  }

  const chatId = ctx.chat.id;
  const userText = ctx.message.text.trim();

  if (!userText || userText.startsWith('/')) return;
  if (userText.length > 10000) {
    await ctx.reply('That message is too long. Please keep it under 10,000 characters.');
    return;
  }
  if (busyChats.has(chatId)) {
    await ctx.reply('I’m still working on your previous message. Please try again shortly.');
    return;
  }

  busyChats.add(chatId);
  const history = getHistory(chatId);
  const previousHistory = history.slice();

  try {
    await ctx.replyWithChatAction('typing');

    const response = await ai.models.generateContent({
      model,
      contents: [
        ...history,
        { role: 'user', parts: [{ text: userText }] },
      ],
    });

    const answer = response.text?.trim();
    if (!answer) {
      await ctx.reply('Gemini returned an empty response. Please try again.');
      return;
    }

    history.push(
      { role: 'user', parts: [{ text: userText }] },
      { role: 'model', parts: [{ text: answer }] },
    );
    if (history.length > historyLimit) {
      history.splice(0, history.length - historyLimit);
    }

    for (let i = 0; i < answer.length; i += 4000) {
      await ctx.reply(answer.slice(i, i + 4000));
    }
  } catch (error) {
    conversations.set(chatId, previousHistory);
    console.error('Gemini request failed:', error);
    await ctx.reply(
      'Sorry, I could not get a response from Gemini. Please try again later. ' +
      'Check the application logs and your Gemini API quota if the problem continues.',
    );
  } finally {
    busyChats.delete(chatId);
  }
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
      allowed_updates: ['message'],
      drop_pending_updates: true,
    });
    console.log(`Webhook configured: ${publicUrl}${webhookPath}`);
    console.log(`Telegram Gemini bot listening on port ${port}; model: ${model}`);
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

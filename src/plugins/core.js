export default {
  name: 'core',
  help: [
    '/start — show this help message',
    '/help — show this help message',
    '/reset — clear this conversation',
    '/model — show the configured model',
  ],
  register(bot, { conversations, helpText, model, requireAllowed }) {
    async function replyWithHelp(ctx) {
      if (!(await requireAllowed(ctx))) return;
      await ctx.reply(helpText);
    }

    bot.command('start', replyWithHelp);
    bot.command('help', replyWithHelp);

    bot.command('reset', async (ctx) => {
      if (!(await requireAllowed(ctx))) return;
      conversations.delete(ctx.chat.id);
      await ctx.reply('Conversation history cleared.');
    });

    bot.command('model', async (ctx) => {
      if (!(await requireAllowed(ctx))) return;
      await ctx.reply(`Current model: ${model}`);
    });
  },
};

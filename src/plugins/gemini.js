const maxMessageLength = 10_000;

export default {
  name: 'gemini',
  help: [],
  register(bot, {
    ai,
    busyChats,
    conversations,
    getHistory,
    historyLimit,
    model,
    requireAllowed,
  }) {
    bot.on('message:text', async (ctx) => {
      if (!(await requireAllowed(ctx))) return;

      const chatId = ctx.chat.id;
      const userText = ctx.message.text.trim();
      if (!userText || userText.startsWith('/')) return;
      if (userText.length > maxMessageLength) {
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
  },
};

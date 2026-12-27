const MAX_MESSAGE_LENGTH = 10000;
const MAX_MEDIA_BYTES = 15 * 1024 * 1024;

export class MediaError extends Error {
  constructor() {
    super('That media file is too large. Please send a file smaller than 15 MB.');
    this.name = 'MediaError';
  }
}

function getAttachment(message) {
  if (message.photo?.length) {
    const photo = message.photo[message.photo.length - 1];
    return { fileId: photo.file_id, mimeType: 'image/jpeg', label: 'photo' };
  }
  if (message.video) {
    return {
      fileId: message.video.file_id,
      mimeType: message.video.mime_type || 'video/mp4',
      label: 'video',
    };
  }
  if (message.animation) {
    return {
      fileId: message.animation.file_id,
      mimeType: message.animation.mime_type || 'video/mp4',
      label: 'video',
    };
  }
  if (message.document) {
    return {
      fileId: message.document.file_id,
      mimeType: message.document.mime_type || 'application/octet-stream',
      label: 'file',
    };
  }
  if (message.video_note) {
    return {
      fileId: message.video_note.file_id,
      mimeType: 'video/mp4',
      label: 'video note',
    };
  }
  if (message.audio || message.voice) {
    const audio = message.audio || message.voice;
    return {
      fileId: audio.file_id,
      mimeType: audio.mime_type || (message.voice ? 'audio/ogg' : 'audio/mpeg'),
      label: 'audio',
    };
  }
  return undefined;
}

function describeMessage(message) {
  if (message.sticker) return `User sent a sticker${message.sticker.emoji ? `: ${message.sticker.emoji}` : ''}.`;
  if (message.location) {
    return `User shared a location: latitude ${message.location.latitude}, longitude ${message.location.longitude}.`;
  }
  if (message.contact) {
    return `User shared a contact: ${message.contact.first_name} ${message.contact.last_name || ''} ${message.contact.phone_number}.`;
  }
  if (message.poll) {
    const options = message.poll.options.map((option) => option.text).join(', ');
    return `User shared a poll: ${message.poll.question}. Options: ${options}.`;
  }
  return 'User shared a Telegram message with no text caption.';
}

export default {
  name: 'gemini',
  help: [],
  register(bot, {
    ai,
    busyChats,
    conversations,
    downloadTelegramFile,
    getHistory,
    historyLimit,
    model,
    requireAllowed,
  }) {
    bot.on('message', async (ctx) => {
      if (!(await requireAllowed(ctx))) return;

      const message = ctx.message;
      const userText = (message.text || message.caption || '').trim();
      const attachment = getAttachment(message);

      if (message.text && userText.startsWith('/')) return;

      await ctx.reply('Choose what to do:', {
        reply_to_message_id: message.message_id,
        reply_markup: {
          inline_keyboard: [[
            { text: 'To Gemini', callback_data: 'gemini:ask' },
            { text: 'Delete', callback_data: 'gemini:delete' },
          ]],
        },
      });
    });

    bot.callbackQuery('gemini:ask', async (ctx) => {
      if (!(await requireAllowed(ctx))) return;

      const actionMessage = ctx.callbackQuery.message;
      const message = actionMessage?.reply_to_message;
      if (!message || message.from?.id !== ctx.from?.id) {
        await ctx.answerCallbackQuery({
          text: 'Only the person who sent this message can choose an action.',
          show_alert: true,
        });
        return;
      }

      const chatId = actionMessage.chat.id;
      if (busyChats.has(chatId)) {
        await ctx.answerCallbackQuery({
          text: 'I’m still working on your previous message. Please try again shortly.',
          show_alert: true,
        });
        return;
      }

      const userText = (message.text || message.caption || '').trim();
      const attachment = getAttachment(message);
      if (userText.length > MAX_MESSAGE_LENGTH) {
        await ctx.answerCallbackQuery({
          text: 'That message is too long. Please keep it under 10,000 characters.',
          show_alert: true,
        });
        return;
      }

      await ctx.answerCallbackQuery();
      await ctx.api.editMessageReplyMarkup(chatId, actionMessage.message_id, {
        inline_keyboard: [],
      });

      busyChats.add(chatId);
      const history = getHistory(chatId);
      const previousHistory = history.slice();
      try {
        await ctx.replyWithChatAction('typing');

        const promptText = userText || (!attachment ? describeMessage(message) : '');
        const parts = [];
        if (promptText) parts.push({ text: promptText });
        if (attachment) {
          const data = await downloadTelegramFile(attachment.fileId);
          if (data.length > MAX_MEDIA_BYTES) throw new MediaError();
          parts.push({
            inlineData: {
              mimeType: attachment.mimeType,
              data: data.toString('base64'),
            },
          });
        }

        const response = await ai.models.generateContent({
          model,
          contents: [
            ...history,
            { role: 'user', parts },
          ],
        });

        const answer = response.text?.trim();
        if (!answer) {
          await ctx.reply('Gemini returned an empty response. Please try again.');
          return;
        }

        history.push(
          {
            role: 'user',
            parts: [{
              text: promptText || `[User sent ${attachment.label}]`,
            }],
          },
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
        if (error instanceof MediaError) {
          await ctx.reply(error.message);
        } else {
          console.error('Gemini request failed:', error);
          await ctx.reply(
            'Sorry, I could not process your message. Please try again later. ' +
            'Check the application logs and your Gemini API quota if the problem continues.',
          );
        }
      } finally {
        busyChats.delete(chatId);
      }
    });

    bot.callbackQuery('gemini:delete', async (ctx) => {
      if (!(await requireAllowed(ctx))) return;

      const actionMessage = ctx.callbackQuery.message;
      const message = actionMessage?.reply_to_message;
      if (!message || message.from?.id !== ctx.from?.id) {
        await ctx.answerCallbackQuery({
          text: 'Only the person who sent this message can choose an action.',
          show_alert: true,
        });
        return;
      }

      const chatId = actionMessage.chat.id;
      if (actionMessage.chat.type === 'private') {
        await ctx.api.deleteMessage(chatId, actionMessage.message_id);
        await ctx.answerCallbackQuery({
          text: 'I removed the buttons. Telegram does not let bots delete your original message in a private chat.',
          show_alert: true,
        });
        return;
      }

      try {
        await ctx.api.deleteMessage(chatId, message.message_id);
      } catch (error) {
        console.error('Could not delete Telegram message:', error);
        await ctx.answerCallbackQuery({
          text: 'I could not delete that message. The bot may need permission to delete messages in this chat.',
          show_alert: true,
        });
        return;
      }

      await ctx.api.deleteMessage(chatId, actionMessage.message_id);
      await ctx.answerCallbackQuery({ text: 'Message deleted.' });
    });
  },
};

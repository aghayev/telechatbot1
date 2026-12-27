# TeleChatBot 1 is a Telegram + Gemini bot for Managed Node.js Hosting

This version uses **Telegram webhooks** and an Express HTTP server. It is designed for managed Node.js hosting that provides a public HTTPS domain and Node.js process management, and therefore works with Hostinger or similar platforms. It does not require an always-running local background worker such as Telegram long polling.

## Requirements

- A managed Node.js hosting plan that supports an Express application (Vercel, Hostinger, etc.)
- A domain or subdomain with HTTPS enabled
- Telegram bot token from [@BotFather](https://t.me/BotFather)
- Gemini API key from [Google AI Studio](https://aistudio.google.com/apikey)

## 1. Create your Telegram bot and Gemini key

1. In Telegram, open [@BotFather](https://t.me/BotFather), run `/newbot`, and copy the token.
2. Create a Gemini API key in Google AI Studio.

## 2. Create your local environment file

1. Copy `.env.example` to `.env`:

   **Windows PowerShell**

   ```powershell
   Copy-Item .env.example .env
   ```

   **macOS or Linux**

   ```bash
   cp .env.example .env
   ```

2. Open `.env` and set your `TELEGRAM_BOT_TOKEN` and `GEMINI_API_KEY` if the Gemini plugin is enabled.
3. After choosing a public HTTPS domain for the app, set `PUBLIC_URL` to that full URL, without a trailing slash (for example, `https://bot.yourdomain.com`).
4. Set a long random `WEBHOOK_SECRET`. You can generate one locally with:

   ```bash
   openssl rand -hex 32
   ```

5. Optionally adjust `GEMINI_MODEL` and `HISTORY_MESSAGES`.
6. Configure `ALLOWED_TELEGRAM_USER_IDS` as described below.
7. To enable `/sipgate bal`, create a sipgate Personal Access Token at [sipgate Personal Access Tokens](https://app.sipgate.com/personal-access-token), grant it the `balance:read` scope, and set its token ID and secret in the environment variables below. The secret is shown only once.

### Securing your bot

To find your numeric Telegram user ID, start a trusted ID lookup bot such as [@userinfobot](https://t.me/userinfobot) and copy the number it shows as your ID. This is a third-party bot, so use another method if you do not want to share your Telegram profile information with it.

`ALLOWED_TELEGRAM_USER_IDS` controls which Telegram accounts can use this bot. Set it in your local `.env` file or in your hosting provider's environment-variable settings. Add one or more **numeric Telegram user IDs**, separated by commas, for example:

```env
ALLOWED_TELEGRAM_USER_IDS=123456789,987654321
```

These are account IDs, not Telegram usernames. Only listed users can use the bot. Leave the value empty for public access.

## 3. Deploy to a managed Node.js host

You can use Vercel, Hostinger, or a similar provider with Express support, environment variables, and HTTPS.

### Vercel example

1. Push the project to a GitHub repository. The local `.env` file is for your computer; Vercel uses environment variables configured in the project dashboard, not `.env.example`.
2. In the [Vercel dashboard](https://vercel.com/dashboard), select **Add New → Project** and import the repository.
3. Keep the project root as the root directory. Vercel should detect the Express app in `src/index.js`.
4. During setup, or afterward under **Project → Settings → Environment Variables**, add each variable listed in the next section. Select the **Production** environment.
5. Set `PUBLIC_URL` to the production deployment's HTTPS URL, usually `https://<project-name>.vercel.app`, and set a fixed `WEBHOOK_SECRET`.
6. Deploy the project. If you add or change environment variables after deployment, redeploy it.
7. Open the production URL to check that the app is running, then send `/start` to your Telegram bot.

Vercel runs Express as a Function rather than as an always-on server. Use the same `WEBHOOK_SECRET` for the deployment; do not rely on the app's generated fallback in a serverless deployment.

### Hostinger example

1. Sign in to Hostinger hPanel.
2. Open **Websites → Create site → Web App**.
3. Choose the domain or subdomain for the bot. A dedicated subdomain such as `bot.yourdomain.com` is a good choice.
4. Choose **Upload your website files** and upload the project ZIP, or deploy from a GitHub repository. You do not need to upload a `.env` file.
5. If Hostinger asks for a framework preset, choose **Other**.
6. Set the start command to `npm start` if it is not detected automatically.
7. Deploy the application and enable/confirm HTTPS for its domain.
8. In hPanel, open the app's settings and find its environment variables section. Add each variable from the next section as a name/value pair, set `PUBLIC_URL` to the app's HTTPS domain, then save and restart or redeploy the app.

Hostinger's UI can change. Follow its current Node.js Web App deployment prompts if labels differ.
Other hosts provide the same concepts under different names, such as application settings, environment variables, build/start commands, and custom domains.

## 4. Set environment variables on your host

For deployment, enter these values in your hosting provider's environment variables/settings, one name/value pair at a time. Do not create or upload a `.env` file on the host. Set `PUBLIC_URL` to the app's full public HTTPS URL, without a trailing slash.

| Variable | Value |
|---|---|
| `TELEGRAM_BOT_TOKEN` | Token from BotFather |
| `GEMINI_API_KEY` | Key from Google AI Studio; required when the `gemini` plugin is enabled |
| `PUBLIC_URL` | Full public HTTPS URL, e.g. `https://<project-name>.vercel.app` on Vercel |
| `WEBHOOK_SECRET` | A long random string (letters and numbers; 32+ characters) |
| `GEMINI_MODEL` | `gemini-3.5-flash-lite` or a model available to your Gemini API key |
| `HISTORY_MESSAGES` | Number of conversation messages to retain (default: `12`) |
| `ALLOWED_TELEGRAM_USER_IDS` | To secure the bot, enter allowed numeric Telegram user IDs, comma-separated; leave empty for public access |
| `ENABLED_PLUGINS` | Optional comma-separated plugin names; defaults to all plugins. Use `none` to disable all plugins |
| `SIPGATE_TOKEN_ID` | Optional sipgate Personal Access Token ID for `/sipgate bal` |
| `SIPGATE_TOKEN_SECRET` | Optional sipgate Personal Access Token secret; keep it private |

After adding or changing environment variables, redeploy or restart the app.

## Plugins

The bot's features live in `src/plugins/` and are loaded automatically at startup. The built-in plugins are:

- `core` — `/start`, `/help`, `/reset`, and `/model`
- `gemini` — replies to messages only when you choose **To Gemini**
- `isa` — `/isa left ...` allowance calculation
- `sipgate` — `/sipgate bal` balance lookup

By default, all plugins are enabled. Set `ENABLED_PLUGINS` to a comma-separated list such as `core,gemini,isa` to enable only those plugins, or set it to `none` to disable them all. `GEMINI_API_KEY` is required only when `gemini` is enabled. Restart or redeploy after changing the setting.

To add a plugin, create a `.js` file in `src/plugins/` and export a default object with a unique lowercase `name`, a `help` array of help lines, and a `register(bot, context)` function. The context provides `requireAllowed(ctx)` for the configured user allowlist, plus shared services such as `conversations`, `getHistory(chatId)`, `busyChats`, `model`, and `historyLimit`. The `ai` service is available when the `gemini` plugin is enabled. Plugins are regular application code, not sandboxed: only add code you trust.

## 5. Test it

Open your app's public URL in a browser, for example:

```text
https://<project-name>.vercel.app/
```

You should see:

```text
Telechatbot1 is running.
```

Then open your Telegram bot and send `/start`, followed by a message.

## Commands

- `/start` — welcome message
- `/help` — show the same help message as `/start`
- `/reset` — clear this chat's in-memory conversation history
- `/model` — show the configured Gemini model
- `/sipgate bal` — fetch and show the current sipgate account balance
- `/isa left {1st_isa_allowance_remaining} {2nd_isa_allowance_remaining}` — calculate the combined ISA allowance remaining for the current tax year when each provider reports its own remaining allowance independently. The calculation adds both figures and subtracts the duplicated £20,000 annual allowance; it reports zero if the result is negative. Enter amounts in pounds, optionally with `£`, commas, and up to two decimal places (example: `/isa left 16652.90 14647.55`).

## Notes

- On startup, the app automatically registers `https://<your-domain>/telegram/webhook` with Telegram using `PUBLIC_URL`.
- No inbound port configuration is required beyond the managed Node.js app's normal HTTPS domain.
- Conversation history is stored in memory and resets when the app restarts or redeploys.
- Every non-command message gets the same **To Gemini** and **Delete** buttons. Messages are not sent to Gemini until you tap **To Gemini**. Photos, videos, documents, and common audio files are downloaded only after you choose Gemini; inline media is limited to 15 MB.
- In private chats, Telegram does not allow bots to delete messages sent by users. The **Delete** button removes its action prompt and explains this limitation. In groups, it deletes the original message when the bot has permission.
- This is not a hardened public production bot. Add persistent storage, rate limiting, monitoring, and privacy controls before opening it to many users.
- Gemini free-tier quotas and model availability can change. Verify the model and limits in your Google AI Studio account.
- Review Google's data handling terms before sending sensitive or customer information to the API.

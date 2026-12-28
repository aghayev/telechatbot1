async function getSipgateBalance() {
  const tokenId = process.env.SIPGATE_TOKEN_ID;
  const tokenSecret = process.env.SIPGATE_TOKEN_SECRET;
  const authorization = Buffer.from(`${tokenId}:${tokenSecret}`).toString('base64');
  const response = await fetch('https://api.sipgate.com/v2/balance', {
    headers: {
      authorization: `Basic ${authorization}`,
      accept: 'application/json',
    },
    signal: AbortSignal.timeout(10_000),
  });

  if (!response.ok) {
    throw new Error(`Sipgate API responded with HTTP ${response.status}`);
  }

  const balance = await response.json();
  if (
    !balance ||
    !Number.isSafeInteger(balance.amount) ||
    typeof balance.currency !== 'string' ||
    !/^[A-Z]{3}$/.test(balance.currency)
  ) {
    throw new Error('Sipgate API returned an invalid balance response');
  }

  return balance;
}

export default {
  name: 'sipgate',
  help: ['/sipgate bal — show the current sipgate balance'],
  register(bot, { requireAllowed }) {
    bot.hears(/^\/sipgate(?:@\w+)?(?:\s+(.*))?$/i, async (ctx) => {
      if (!(await requireAllowed(ctx))) return;

      const args = (ctx.match[1] || '').trim().split(/\s+/).filter(Boolean);
      if (args.length !== 1 || args[0].toLowerCase() !== 'bal') {
        await ctx.reply('Usage: /sipgate bal');
        return;
      }
      if (!process.env.SIPGATE_TOKEN_ID || !process.env.SIPGATE_TOKEN_SECRET) {
        await ctx.reply('Sipgate balance is not configured. Set SIPGATE_TOKEN_ID and SIPGATE_TOKEN_SECRET.');
        return;
      }

      let formattedBalance;
      try {
        const balance = await getSipgateBalance();
        formattedBalance = new Intl.NumberFormat('en-GB', {
          style: 'currency',
          currency: balance.currency,
        }).format(balance.amount / 10_000);
      } catch (error) {
        console.error('Sipgate balance request failed:', error);
        await ctx.reply('Could not retrieve the Sipgate balance. Check the API token, its balance:read scope, and the application logs.');
        return;
      }

      await ctx.reply(`Sipgate remaining balance: ${formattedBalance}`);
    });
  },
};

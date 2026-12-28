function parsePoundsToPence(value) {
  const normalized = value.replace(/^£/, '').replace(/,/g, '');
  if (!/^\d+(?:\.\d{1,2})?$/.test(normalized)) return null;

  const [pounds, pence = ''] = normalized.split('.');
  const amount = Number(pounds) * 100 + Number(pence.padEnd(2, '0'));
  return Number.isSafeInteger(amount) ? amount : null;
}

function getUkTaxYear(date = new Date()) {
  let year = date.getUTCFullYear();
  if (date.getTime() < Date.UTC(year, 3, 6)) year -= 1;
  return `${year}/${String(year + 1).slice(-2)}`;
}

const formatGbp = new Intl.NumberFormat('en-GB', {
  style: 'currency',
  currency: 'GBP',
});
const maxIsaAllowancePence = 2_000_000;

export default {
  name: 'isa',
  help: [
    '/isa left {first_isa_allowance_remaining} {second_isa_allowance_remaining} — combined remaining allowance (provider 1 + provider 2 − £20,000)',
  ],
  register(bot, { requireAllowed }) {
    bot.hears(/^\/isa(?:@\w+)?(?:\s+(.*))?$/i, async (ctx) => {
      if (!(await requireAllowed(ctx))) return;

      const args = (ctx.match[1] || '').trim().split(/\s+/).filter(Boolean);
      if (args.length !== 3 || args[0].toLowerCase() !== 'left') {
        await ctx.reply('Usage: /isa left {first_isa_allowance_remaining} {second_isa_allowance_remaining}');
        return;
      }

      const firstAccountPence = parsePoundsToPence(args[1]);
      const secondAccountPence = parsePoundsToPence(args[2]);
      if (firstAccountPence === null || secondAccountPence === null) {
        await ctx.reply('Enter both providers’ remaining ISA allowances as non-negative GBP amounts, e.g. /isa left 16652.90 14647.55');
        return;
      }

      const reportedRemainingPence = firstAccountPence + secondAccountPence;
      if (!Number.isSafeInteger(reportedRemainingPence)) {
        await ctx.reply('Those amounts are too large. Please enter valid GBP amounts.');
        return;
      }
      const combinedRemainingPence = reportedRemainingPence - maxIsaAllowancePence;
      const remainingPence = Math.max(0, combinedRemainingPence);
      const excessPence = Math.max(0, -combinedRemainingPence);
      const calculation =
        `(${formatGbp.format(firstAccountPence / 100)} + ` +
        `${formatGbp.format(secondAccountPence / 100)}) - ` +
        `${formatGbp.format(maxIsaAllowancePence / 100)} = ` +
        formatGbp.format(combinedRemainingPence / 100);

      await ctx.reply(
        `Combined ISA allowance remaining for the ${getUkTaxYear()} tax year: ${formatGbp.format(remainingPence / 100)}\n` +
        `ISA 1 provider reports: ${formatGbp.format(firstAccountPence / 100)} remaining\n` +
        `ISA 2 provider reports: ${formatGbp.format(secondAccountPence / 100)} remaining\n` +
        `Calculation: ${calculation}` +
        (excessPence > 0 ? `\nBased on these figures, contributions exceed the £20,000 annual allowance by ${formatGbp.format(excessPence / 100)}.` : ''),
      );
    });
  },
};

const express = require('express');
const { Client, GatewayIntentBits: I } = require('discord.js');
const app = express(), viewers = new Map();

const bot = new Client({ intents: [I.Guilds, I.GuildMessages, I.MessageContent] });

function toData(m) {
  const media = [];

  m.attachments.forEach(a => {
    const type = a.contentType || '';
    if (type.startsWith('image/')) media.push({ url: a.url });
    if (type.startsWith('video/')) media.push({ url: a.url, video: true });
  });

  m.embeds.forEach(e => {
    if (e.data.type === 'gifv' && e.video) {
      media.push({ url: e.video.proxyURL || e.video.url, video: true });
    } else if (e.data.type === 'image' && e.thumbnail) {
      media.push({ url: e.thumbnail.proxyURL || e.thumbnail.url });
    }
  });

  return { id: m.id, user: m.author.username, text: m.content, media };
}

function channelFor(req) {
  return req.query.channel === '2' ? process.env.CHANNEL_ID_2 : process.env.CHANNEL_ID;
}

// health check: lets a pinging service keep the bot awake
app.get('/', (req, res) => res.send('ok'));

// live stream: only new messages from now on
app.get('/messages', (req, res) => {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Access-Control-Allow-Origin': '*'
  });
  res.flushHeaders();
  viewers.set(res, channelFor(req));
  req.on('close', () => viewers.delete(res));
});

// history: 50 messages at a time, newest first. Pass ?before=<message id> for older ones.
app.get('/history', async (req, res) => {
  res.set('Access-Control-Allow-Origin', '*');
  if (!bot.isReady()) return res.status(503).json({ error: 'Bot is still starting' });
  try {
    const channel = await bot.channels.fetch(channelFor(req));
    const options = { limit: 50 };
    if (/^\d+$/.test(req.query.before || '')) options.before = req.query.before;
    const page = await channel.messages.fetch(options);
    res.json({ messages: [...page.values()].map(toData), more: page.size === 50 });
  } catch (err) {
    console.error('Could not load history:', err.message);
    res.status(500).json({ error: 'Could not load messages' });
  }
});

function send(m) {
  const line = `data: ${JSON.stringify(toData(m))}\n\n`;
  viewers.forEach((id, res) => {
    if (id === m.channelId) res.write(line);
  });
}

bot.on('messageCreate', send);
bot.on('messageUpdate', (_, m) => send(m));

bot.login(process.env.DISCORD_TOKEN);
app.listen(process.env.PORT || 3000);

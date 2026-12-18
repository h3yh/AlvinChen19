const express = require('express');
const { Client, GatewayIntentBits: I } = require('discord.js');
const app = express(), viewers = new Map();

const bot = new Client({ intents: [I.Guilds, I.GuildMessages, I.MessageContent] });

function format(m) {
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

  const data = JSON.stringify({ id: m.id, user: m.author.username, text: m.content, media });
  return `data: ${data}\n\n`;
}

app.get('/messages', async (req, res) => {
  const id = req.query.channel === '2' ? process.env.CHANNEL_ID_2 : process.env.CHANNEL_ID;

  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Access-Control-Allow-Origin': '*'
  });
  res.flushHeaders();
  viewers.set(res, id);
  req.on('close', () => viewers.delete(res));

  // send recent history, oldest first
  try {
    const channel = await bot.channels.fetch(id);
    const history = await channel.messages.fetch({ limit: 50 });
    [...history.values()].reverse().forEach(m => res.write(format(m)));
  } catch (err) {
    console.error('Could not load history:', err.message);
  }
});

function send(m) {
  const line = format(m);
  viewers.forEach((id, res) => {
    if (id === m.channelId) res.write(line);
  });
}

bot.on('messageCreate', send);
bot.on('messageUpdate', (_, m) => send(m));

bot.login(process.env.DISCORD_TOKEN);
app.listen(process.env.PORT || 3000);

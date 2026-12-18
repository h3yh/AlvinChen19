const express = require('express');
const { Client, GatewayIntentBits: I } = require('discord.js');
const app = express(), viewers = new Set();

app.get('/messages', (req, res) => {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Access-Control-Allow-Origin': '*'
  });
  res.flushHeaders();
  viewers.add(res);
  req.on('close', () => viewers.delete(res));
});

const bot = new Client({ intents: [I.Guilds, I.GuildMessages, I.MessageContent] });

function send(m) {
  if (m.channelId !== process.env.CHANNEL_ID) return;
  const media = [];

  // uploaded files
  m.attachments.forEach(a => {
    const type = a.contentType || '';
    if (type.startsWith('image/')) media.push({ url: a.url });
    if (type.startsWith('video/')) media.push({ url: a.url, video: true });
  });

  // GIF picker and image links
  m.embeds.forEach(e => {
    if (e.data.type === 'gifv' && e.video) {
      media.push({ url: e.video.proxyURL || e.video.url, video: true });
    } else if (e.data.type === 'image' && e.thumbnail) {
      media.push({ url: e.thumbnail.proxyURL || e.thumbnail.url });
    }
  });

  const data = JSON.stringify({ id: m.id, user: m.author.username, text: m.content, media });
  viewers.forEach(res => res.write(`data: ${data}\n\n`));
}

bot.on('messageCreate', send);
bot.on('messageUpdate', (_, m) => send(m)); // GIF previews can arrive late

bot.login(process.env.DISCORD_TOKEN);
app.listen(process.env.PORT || 3000);

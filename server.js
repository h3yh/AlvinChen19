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
bot.on('messageCreate', m => {
  if (m.channelId !== process.env.CHANNEL_ID) return;
  const data = JSON.stringify({ user: m.author.username, text: m.content });
  viewers.forEach(res => res.write(`data: ${data}\n\n`));
});

bot.login(process.env.DISCORD_TOKEN);
app.listen(process.env.PORT || 3000);
const express = require('express');
const { Client, GatewayIntentBits: I, Partials: P } = require('discord.js');
const app = express(), viewers = new Map(), favorites = new Map();
const STAR = '\u2B50';

const bot = new Client({
  intents: [I.Guilds, I.GuildMessages, I.MessageContent, I.GuildMessageReactions],
  partials: [P.Message, P.Channel, P.Reaction]
});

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

  const starred = m.reactions.cache.some(r => r.emoji.name === STAR && r.count > 0);
  return { id: m.id, user: m.author.username, text: m.content, media, starred };
}

function channelFor(req) {
  return req.query.channel === '2' ? process.env.CHANNEL_ID_2 : process.env.CHANNEL_ID;
}

// health check: lets a pinging service keep the bot awake
app.get('/', (req, res) => res.send('ok'));

// live stream: only new messages and changes from now on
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

// favorites: messages with a star reaction. The channel's latest 2000 messages are
// scanned once (the first time anyone asks), then kept up to date from live events.
let scan = null;
function ensureScan() {
  if (!scan) {
    scan = (async () => {
      const channel = await bot.channels.fetch(process.env.CHANNEL_ID_2);
      let before;
      for (let i = 0; i < 20; i++) {
        const options = { limit: 100 };
        if (before) options.before = before;
        const page = await channel.messages.fetch(options);
        page.forEach(m => {
          const data = toData(m);
          if (data.starred) favorites.set(data.id, data);
        });
        if (page.size < 100) break;
        before = page.last().id;
      }
      return true;
    })().catch(err => {
      console.error('Favorites scan failed:', err.message);
      scan = null;
      return false;
    });
  }
  return scan;
}

app.get('/favorites', async (req, res) => {
  res.set('Access-Control-Allow-Origin', '*');
  if (!bot.isReady()) return res.status(503).json({ error: 'Bot is still starting' });
  if (!(await ensureScan())) return res.status(500).json({ error: 'Could not load favorites' });
  const list = [...favorites.values()].sort((a, b) => (BigInt(b.id) > BigInt(a.id) ? 1 : -1));
  res.json({ messages: list });
});

// send a message (or a change to it) to every open page watching its channel
function publish(m) {
  try {
    const data = toData(m);
    if (m.channelId === process.env.CHANNEL_ID_2) {
      if (data.starred) favorites.set(data.id, data);
      else favorites.delete(data.id);
    }
    const line = `data: ${JSON.stringify(data)}\n\n`;
    viewers.forEach((id, res) => {
      if (id === m.channelId) res.write(line);
    });
  } catch (err) {
    console.error('Could not publish message:', err.message);
  }
}

// old messages arrive as partial objects; load the full version first
async function full(m) {
  if (!m.partial) return m;
  try { return await m.fetch(); } catch { return null; }
}

bot.on('messageCreate', publish);
bot.on('messageUpdate', async (_, m) => { m = await full(m); if (m) publish(m); });
bot.on('messageDelete', m => favorites.delete(m.id));

async function onReaction(reaction) {
  if (reaction.emoji.name !== STAR) return;
  const m = await full(reaction.message);
  if (m) publish(m);
}
bot.on('messageReactionAdd', onReaction);
bot.on('messageReactionRemove', onReaction);

bot.login(process.env.DISCORD_TOKEN);
app.listen(process.env.PORT || 3000);

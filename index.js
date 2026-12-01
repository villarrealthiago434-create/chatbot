const express = require('express');
const { createClient } = require('@supabase/supabase-js');

const app = express();
app.use(express.json());

const PORT = process.env.PORT || 3000;

const VERIFY_TOKEN = process.env.VERIFY_TOKEN || 'cuidarbot_clave_123';
const WHATSAPP_TOKEN = process.env.WHATSAPP_TOKEN || 'EAAproh0JCfoBTFoqmpw1UBqaJBVHB1ww80e8IbfZBWYLBLLdAXzawzGHeihb';
const PHONE_NUMBER_ID = process.env.PHONE_NUMBER_ID || '1537340806120447';
const TELEGRAM_BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN || '9191798814:AAG1';
const TELEGRAM_CHAT_ID = process.env.TELEGRAM_CHAT_ID || '-5328469097';

const SUPABASE_URL = process.env.SUPABASE_URL || '';
const SUPABASE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_ANON_KEY || '';
const supabase = SUPABASE_URL && SUPABASE_KEY ? createClient(SUPABASE_URL, SUPABASE_KEY) : null;

app.get('/', (_req, res) => {
  res.status(200).send('CuidarBot activo');
});

app.get('/health', (_req, res) => {
  res.status(200).json({ status: 'ok', service: 'CuidarBot' });
});

app.get('/webhook', (req, res) => {
  const mode = req.query['hub.mode'];
  const token = req.query['hub.verify_token'];
  const challenge = req.query['hub.challenge'];

  if (mode === 'subscribe' && token === VERIFY_TOKEN && challenge) {
    return res.status(200).send(String(challenge));
  }

  return res.sendStatus(403);
});

async function sendTelegramAlert(text) {
  if (!TELEGRAM_BOT_TOKEN || !TELEGRAM_CHAT_ID) return;

  await fetch(`https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/sendMessage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      chat_id: TELEGRAM_CHAT_ID,
      text,
    }),
  }).catch((err) => console.error('Error enviando alerta a Telegram:', err));
}

async function sendWhatsAppReply(to, body) {
  if (!WHATSAPP_TOKEN || !PHONE_NUMBER_ID || !to) return;

  await fetch(`https://graph.facebook.com/v22.0/${PHONE_NUMBER_ID}/messages`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${WHATSAPP_TOKEN}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      messaging_product: 'whatsapp',
      to,
      text: { body },
    }),
  }).catch((err) => console.error('Error enviando respuesta por WhatsApp:', err));
}

async function logInquiryToSupabase(phone, messageText) {
  if (!supabase) return;

  const { error } = await supabase
    .from('consultas')
    .insert([{ telefono: phone, mensaje: messageText, origen: 'whatsapp' }]);

  if (error) {
    console.error('Error guardando en Supabase:', error.message);
  }
}

app.post('/webhook', async (req, res) => {
  res.sendStatus(200);

  try {
    const entry = req.body?.entry?.[0];
    const change = entry?.changes?.[0];
    const message = change?.value?.messages?.[0];

    if (!message || message.type !== 'text') return;

    const from = message.from;
    const text = message.text?.body?.trim() || '';

    await logInquiryToSupabase(from, text);
    await sendTelegramAlert(`Nueva consulta en CuidarBot\nTeléfono: ${from}\nMensaje: ${text}`);

    const reply =
      'Hola, soy CuidarBot. Recibimos tu consulta y nuestro equipo la revisará a la brevedad. ¿En qué podemos ayudarte?';
    await sendWhatsAppReply(from, reply);
  } catch (err) {
    console.error('Error procesando webhook POST:', err);
  }
});

app.listen(PORT, () => {
  console.log(`CuidarBot escuchando en el puerto ${PORT}`);
});

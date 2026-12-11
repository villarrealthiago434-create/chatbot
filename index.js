const express = require('express');
const { createClient } = require('@supabase/supabase-js');

const app = express();
app.use(express.json());

const PORT = process.env.PORT || 3000;
const VERIFY_TOKEN = process.env.VERIFY_TOKEN || 'cuidarbot_clave_123';
const WHATSAPP_TOKEN = process.env.WHATSAPP_TOKEN;
const PHONE_NUMBER_ID = process.env.PHONE_NUMBER_ID;
const TELEGRAM_BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN;
const TELEGRAM_CHAT_ID = process.env.TELEGRAM_CHAT_ID;
const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_KEY = process.env.SUPABASE_KEY;

const supabase = (SUPABASE_URL && SUPABASE_KEY)
  ? createClient(SUPABASE_URL, SUPABASE_KEY)
  : null;

// Ruta de salud
app.get('/', (req, res) => {
  res.status(200).send('CuidarBot activo');
});

app.get('/health', (req, res) => {
  res.status(200).json({ status: 'ok' });
});

// RUTA TEMPORAL PARA REGISTRAR EL WEBHOOK EN LA APP DE META
app.get('/registrar-webhook', async (req, res) => {
  try {
    const rawSecret = Array.isArray(req.query.secret) ? req.query.secret[0] : req.query.secret;
    const secret = rawSecret ? String(rawSecret).trim() : '';
    if (!secret) {
      return res.status(400).send('Falta ?secret=TU_CLAVE_SECRETA al final de la URL');
    }

    const params = new URLSearchParams({
      object: 'whatsapp_business_account',
      callback_url: 'https://chatbot-63ov.onrender.com/webhook',
      verify_token: VERIFY_TOKEN,
      fields: 'messages',
      access_token: `2933093623728634|${secret}`
    });

    const response = await fetch('https://graph.facebook.com/v22.0/2933093623728634/subscriptions', {
      method: 'POST',
      body: params
    });

    const data = await response.json();
    res.status(response.status).json(data);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// RUTA TEMPORAL PARA SUSCRIBIR LA CUENTA DE WHATSAPP (WABA) A LA APP
app.get('/suscribir-waba', async (req, res) => {
  try {
    const rawWaba = Array.isArray(req.query.waba_id) ? req.query.waba_id[0] : req.query.waba_id;
    const rawToken = Array.isArray(req.query.token) ? req.query.token[0] : req.query.token;
    const wabaId = rawWaba ? String(rawWaba).trim() : '';
    const token = rawToken ? String(rawToken).trim() : '';

    if (!wabaId || !token) {
      return res.status(400).send('Falta ?waba_id=TU_WABA_ID&token=TU_WHATSAPP_TOKEN');
    }

    const response = await fetch(`https://graph.facebook.com/v22.0/${wabaId}/subscribed_apps`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${token}`
      }
    });

    const data = await response.json();
    res.status(response.status).json(data);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Validación GET del Webhook de Meta
app.get('/webhook', (req, res) => {
  const mode = req.query['hub.mode'];
  const token = req.query['hub.verify_token'];
  const challenge = req.query['hub.challenge'];

  if (mode === 'subscribe' && token === VERIFY_TOKEN) {
    return res.status(200).send(challenge);
  }
  return res.sendStatus(403);
});

// Recepción de mensajes POST desde WhatsApp
app.post('/webhook', async (req, res) => {
  console.log('Webhook recibido:', JSON.stringify(req.body));
  res.sendStatus(200);

  try {
    const entry = req.body.entry?.[0];
    const changes = entry?.changes?.[0];
    const value = changes?.value;
    const message = value?.messages?.[0];

    if (!message || message.type !== 'text') return;

    const from = message.from;
    const text = message.text.body;
    const contactName = value?.contacts?.[0]?.profile?.name || 'Sin nombre';

    const replyText = `Hola ${contactName}, recibimos tu consulta en el geriátrico: "${text}". En breve nuestro equipo se comunicará con vos.`;

    // 1. Responder por WhatsApp
    if (WHATSAPP_TOKEN && PHONE_NUMBER_ID) {
      const waRes = await fetch(`https://graph.facebook.com/v22.0/${PHONE_NUMBER_ID}/messages`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${WHATSAPP_TOKEN}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          messaging_product: 'whatsapp',
          to: from,
          text: { body: replyText }
        })
      });
      const waData = await waRes.json();
      console.log('Respuesta WhatsApp API:', JSON.stringify(waData));
    }

    // 2. Avisar por Telegram
    if (TELEGRAM_BOT_TOKEN && TELEGRAM_CHAT_ID) {
      const tgMsg = `📩 *Nueva consulta WhatsApp*\n👤 *Nombre:* ${contactName}\n📱 *Tel:* ${from}\n💬 *Mensaje:* ${text}`;
      const tgRes = await fetch(`https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chat_id: TELEGRAM_CHAT_ID,
          text: tgMsg,
          parse_mode: 'Markdown'
        })
      });
      const tgData = await tgRes.json();
      console.log('Respuesta Telegram API:', JSON.stringify(tgData));
    }

    // 3. Guardar en Supabase
    if (supabase) {
      const { error: sbError } = await supabase.from('consultas').insert([
        { telefono: from, nombre: contactName, mensaje: text, respuesta: replyText }
      ]);
      if (sbError) {
        console.error('Error Supabase:', sbError);
      } else {
        console.log('Guardado en Supabase OK');
      }
    }
  } catch (error) {
    console.error('Error procesando mensaje:', error);
  }
});

app.listen(PORT, () => {
  console.log(`Servidor CuidarBot corriendo en puerto ${PORT}`);
});

const express = require('express');
const { createClient } = require('@supabase/supabase-js');

const app = express();
app.use(express.json());

const PORT = process.env.PORT || 3000;
const VERIFY_TOKEN = process.env.VERIFY_TOKEN || 'cuidarbot_clave_123';
const WHATSAPP_TOKEN =
  process.env.WHATSAPP_TOKEN ||
  'EAAprohOJCfoBTFoqmpw1UBqaJBVHB1ww80e8IbfZBWyLBLLdAXzawzGHeihbhZB87ofZAzczJ82TD3hEngLyjUN8R6YMwa9DW1w3hOjC41z7q7ZAF8v5fcQrhOzugVY9HiB3JboxxC3aZBT1BLXTf0PAcHWDu7AiIXIKOXZC4KXisf870bqfPklAp0TgWmgHWpGpKiwa8dQ1jHLKVs5mXY8aH359qb1ZCakGTmL';
const PHONE_NUMBER_ID = process.env.PHONE_NUMBER_ID || '1537340806120447';
const SUPABASE_URL =
  process.env.SUPABASE_URL || 'https://tuxharkznvqdmxjandsh.supabase.co';
const SUPABASE_KEY =
  process.env.SUPABASE_KEY ||
  'sb_publishable_yUrxxgz8N9GbVW1m17-Mrw_Kmw3If06';
const TELEGRAM_BOT_TOKEN =
  process.env.TELEGRAM_BOT_TOKEN ||
  '9191798814:AAG1ZUKR1MWHoycKE3PrKofV9FXs-Ld2HAU';
const TELEGRAM_CHAT_ID = process.env.TELEGRAM_CHAT_ID || '-5328469097';

const supabase = createClient(SUPABASE_URL, SUPABASE_KEY);
const sesiones = new Map();

function dentroHorarioAtencion() {
  const ahora = new Date(
    new Date().toLocaleString('en-US', { timeZone: 'America/Argentina/Cordoba' })
  );
  const minutos = ahora.getHours() * 60 + ahora.getMinutes();
  const manana = minutos >= 9 * 60 && minutos <= 12 * 60;
  const tarde = minutos >= 17 * 60 && minutos <= 19 * 60 + 30;
  return manana || tarde;
}

async function enviarWhatsApp(to, text) {
  const url = `https://graph.facebook.com/v21.0/${PHONE_NUMBER_ID}/messages`;
  const resp = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${WHATSAPP_TOKEN}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      messaging_product: 'whatsapp',
      to,
      type: 'text',
      text: { body: text }
    })
  });
  if (!resp.ok) {
    const err = await resp.text();
    console.error('Error enviando WhatsApp:', err);
  }
}

async function enviarTelegram(text) {
  if (!TELEGRAM_BOT_TOKEN || !TELEGRAM_CHAT_ID) return;
  const url = `https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/sendMessage`;
  const resp = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      chat_id: TELEGRAM_CHAT_ID,
      text
    })
  });
  if (!resp.ok) {
    const err = await resp.text();
    console.error('Error enviando Telegram:', err);
  }
}

app.get('/health', (req, res) => {
  res.status(200).send('OK');
});

app.get('/webhook', (req, res) => {
  const mode = req.query['hub.mode'];
  const token = req.query['hub.verify_token'];
  const challenge = req.query['hub.challenge'];

  if (mode === 'subscribe' && token === VERIFY_TOKEN) {
    return res.status(200).send(challenge);
  }
  return res.sendStatus(403);
});

app.post('/webhook', async (req, res) => {
  res.sendStatus(200);

  try {
    const entry = req.body?.entry?.[0];
    const change = entry?.changes?.[0];
    const message = change?.value?.messages?.[0];
    const contact = change?.value?.contacts?.[0];

    if (!message || message.type !== 'text') return;

    const from = message.from;
    const nombrePerfil = contact?.profile?.name || 'Sin nombre';
    const texto = message.text.body.trim();

    if (dentroHorarioAtencion()) {
      await enviarWhatsApp(
        from,
        'Hola, en este momento estamos dentro del horario de atención (09:00 a 12:00 y 17:00 a 19:30). En breve te responderán.'
      );
      return;
    }

    const sesion = sesiones.get(from);

    if (!sesion) {
      sesiones.set(from, { paso: 'categoria', nombre: nombrePerfil });
      await enviarWhatsApp(
        from,
        'Hola, soy CuidarBot. En este momento estamos fuera del horario de atención (09:00 a 12:00 y 17:00 a 19:30).\n\n¿Sobre qué es tu consulta? Responde con un número:\n1 - Paciente\n2 - Ingreso\n3 - Otro'
      );
      return;
    }

    if (sesion.paso === 'categoria') {
      let categoria = 'OTRO';
      if (texto === '1') categoria = 'PACIENTE';
      else if (texto === '2') categoria = 'INGRESO';
      else if (texto === '3') categoria = 'OTRO';
      else {
        await enviarWhatsApp(
          from,
          'Por favor responde solo con *1* (Paciente), *2* (Ingreso) o *3* (Otro).'
        );
        return;
      }

      sesiones.set(from, { paso: 'detalle', nombre: sesion.nombre, categoria });
      await enviarWhatsApp(
        from,
        'Perfecto. Escribe ahora los detalles de tu consulta (nombre del residente si aplica, motivo y teléfono de contacto):'
      );
      return;
    }

    if (sesion.paso === 'detalle') {
      const { error } = await supabase.from('consultas_whatsapp').insert({
        telefono: from,
        nombre: sesion.nombre,
        categoria: sesion.categoria,
        detalle: texto,
        notificado: true
      });

      if (error) {
        console.error('Error guardando en Supabase:', error);
        await enviarWhatsApp(
          from,
          'Hubo un inconveniente al registrar tu consulta. Intenta nuevamente en unos minutos.'
        );
        return;
      }

      sesiones.delete(from);

      await enviarWhatsApp(
        from,
        'Tu consulta quedó registrada. Las encargadas la revisarán en el próximo horario de atención.'
      );

      await enviarTelegram(
        `📌 Nueva consulta WhatsApp (${sesion.categoria})\n` +
          `👤 Contacto: ${sesion.nombre}\n` +
          `📞 Teléfono: ${from}\n` +
          `📝 Detalle: ${texto}`
      );
    }
  } catch (err) {
    console.error('Error en webhook:', err);
  }
});

app.listen(PORT, () => {
  console.log(`Servidor corriendo en puerto ${PORT}`);
});

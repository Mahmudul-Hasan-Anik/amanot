import { Buffer } from 'node:buffer';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const reply = (status: string) => Response.json({ status }, { headers: cors });
const limit = 5 * 1024 * 1024;

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: cors });
  if (req.method !== 'POST') return new Response(null, { status: 405 });
  try {
    const Authorization = req.headers.get('Authorization');
    if (!Authorization) return reply('denied');
    if (Number(req.headers.get('content-length')) > limit) return reply('large');
    const bytes = await req.arrayBuffer();
    if (bytes.byteLength > limit) return reply('large');
    const { society, backup, action = 'send', address } = JSON.parse(new TextDecoder().decode(bytes));
    if (typeof society !== 'string' || !/^[a-f0-9-]{36}$/.test(society)) return reply('invalid');
    const env = Deno.env;
    const rpc = env.get('SUPABASE_URL') + '/rest/v1/rpc/';
    const headers = { Authorization, apikey: env.get('SUPABASE_ANON_KEY')!, 'Content-Type': 'application/json' };
    const lookup = await fetch(rpc + 'backup_destination', {
      method: 'POST', headers, body: JSON.stringify({ sid: society }),
    });
    if (!lookup.ok) return reply('denied');
    const destination = await lookup.json();
    if (!destination?.actor) return reply('denied');
    const token = env.get('RESEND_API_KEY');
    const from = env.get('BACKUP_FROM');
    if (!token || !from) return reply('setup');
    if (action === 'request') {
      if (typeof address !== 'string' || address.length > 254 ||
          !/^[a-z0-9_+%-]+(?:\.[a-z0-9_+%-]+)*@(?:[a-z0-9-]+\.)+[a-z]{2,63}$/i.test(address)) return reply('invalid');
      const secret = env.get('SUPABASE_SERVICE_ROLE_KEY');
      if (!secret) return reply('setup');
      const otp = String(crypto.getRandomValues(new Uint32Array(1))[0] % 1000000).padStart(6, '0');
      const start = await fetch(rpc + 'start_backup_verification', {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + secret, apikey: secret, 'Content-Type': 'application/json' },
        body: JSON.stringify({ sid: society, actor: destination.actor, address, otp }),
      });
      if (!start.ok) return reply('failed');
      if (await start.json() !== true) return reply('busy');
      const mail = await fetch('https://api.resend.com/emails', {
        method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
        body: JSON.stringify({ from, to: [address], subject: 'Amanot | Verify backup email',
          text: 'Your Amanot verification code is ' + otp + '. It expires in 10 minutes. Do not share this code. Ignore this email if you did not request it.' }),
      });
      return reply(mail.ok && (await mail.json()).id ? 'accepted' : 'failed');
    }
    if (action !== 'send' || backup?.version !== 1 || backup.app !== 'Amanot' ||
        !Array.isArray(backup.members) || !Array.isArray(backup.savings)) return reply('invalid');
    if (!destination.email || address !== destination.email) return reply('changed');
    const check = await fetch(env.get('SUPABASE_URL') + '/rest/v1/rpc/request_backup_email', {
      method: 'POST',
      headers: { Authorization, apikey: env.get('SUPABASE_ANON_KEY')!, 'Content-Type': 'application/json' },
      body: JSON.stringify({ expected_id: society }),
    });
    if (!check.ok) return reply('denied');
    const status = await check.json();
    if (status !== 'ok') return reply(status === 'busy' ? 'busy' : 'denied');

    const routes = JSON.parse(env.get('BACKUP_ROUTES') || '{}');
    const route = routes[society];
    if (typeof route?.key !== 'string' || !/^[a-f0-9]{64}$/i.test(route.key)) return reply('setup');

    const key = await crypto.subtle.importKey('raw', Uint8Array.from(Buffer.from(route.key, 'hex')),
      'AES-GCM', false, ['encrypt']);
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const encrypted = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key,
      new TextEncoder().encode(JSON.stringify(backup)));
    const content = Buffer.concat([iv, new Uint8Array(encrypted)]).toString('base64');
    const filename = 'backup-' + new Date().toISOString().replace(/:/g, '-') + '.amanot';
    const sent = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from, to: [destination.email], subject: 'Amanot | Encrypted society backup',
        text: 'Your requested encrypted JSON backup is attached. Use the offline Amanot recovery tool and your society recovery key.',
        attachments: [{ filename, content }],
      }),
    });
    return reply(sent.ok && (await sent.json()).id ? 'accepted' : 'failed');
  } catch {
    return reply('failed');
  }
});


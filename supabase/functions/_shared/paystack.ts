import { createClient } from 'npm:@supabase/supabase-js@2';

export const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...corsHeaders() } });
export const corsHeaders = () => ({ 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, apikey, content-type, x-client-info', 'access-control-allow-methods': 'POST, OPTIONS' });
export const options = (request: Request) => request.method === 'OPTIONS' ? new Response('ok', { headers: corsHeaders() }) : null;
export const serverClient = () => createClient(Deno.env.get('SUPABASE_URL') || '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '', { auth: { persistSession: false } });
export async function authenticatedUser(request: Request) {
  const header = request.headers.get('authorization') || '';
  const token = header.replace(/^Bearer\s+/i, '');
  if (!token) return { user: null, error: 'Authentication required.' };
  const client = createClient(Deno.env.get('SUPABASE_URL') || '', Deno.env.get('SUPABASE_ANON_KEY') || '', { auth: { persistSession: false }, global: { headers: { Authorization: `Bearer ${token}` } } });
  const { data, error } = await client.auth.getUser(token);
  return { user: data.user, error: error?.message || null };
}
export async function paystackRequest(path: string, init: RequestInit = {}) {
  const secret = Deno.env.get('PAYSTACK_SECRET_KEY') || '';
  if (!secret) throw new Error('Paystack is not configured. Add a test secret key to Supabase Edge Function settings.');
  const response = await fetch(`https://api.paystack.co${path}`, { ...init, headers: { authorization: `Bearer ${secret}`, 'content-type': 'application/json', ...(init.headers || {}) } });
  const payload = await response.json().catch(() => null);
  if (!response.ok || !payload?.status) throw new Error(payload?.message || `Paystack request failed (${response.status}).`);
  return payload.data;
}
export function gatewayMode() {
  const key = Deno.env.get('PAYSTACK_SECRET_KEY') || '';
  if (key.startsWith('sk_test_')) return 'test';
  if (key.startsWith('sk_live_') && Deno.env.get('PAYSTACK_LIVE_ENABLED') === 'true') return 'live';
  return null;
}
export async function verifyPaystackWebhook(raw: string, request: Request) {
  const newHeader = request.headers.get('paystack-signature');
  const oldHeader = request.headers.get('x-paystack-signature');
  const secrets = (Deno.env.get('PAYSTACK_WEBHOOK_SECRETS') || '').split(',').map((x) => x.trim()).filter(Boolean);
  if (newHeader) {
    let timestamp = '';
    const signatures: string[] = [];
    for (const part of newHeader.split(',')) {
      const index = part.indexOf('=');
      if (index < 0) continue;
      const key = part.slice(0, index).trim(), value = part.slice(index + 1).trim();
      if (key === 't') timestamp = value;
      if (key === 'v1') { const split = value.indexOf(':'); if (split > 0) signatures.push(value.slice(split + 1)); }
    }
    const seconds = Number(timestamp);
    if (!Number.isFinite(seconds) || Math.abs(Date.now() / 1000 - seconds) > 300) return false;
    for (const secret of secrets) {
      const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-512' }, false, ['sign']);
      const signature = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${timestamp}.${raw}`)));
      const hex = Array.from(signature, (byte) => byte.toString(16).padStart(2, '0')).join('');
      if (signatures.some((candidate) => constantTimeEqual(hex, candidate))) return true;
    }
    return false;
  }
  if (oldHeader) {
    const secret = Deno.env.get('PAYSTACK_SECRET_KEY') || '';
    if (!secret) return false;
    const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-512' }, false, ['sign']);
    const signature = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(raw)));
    return constantTimeEqual(Array.from(signature, (byte) => byte.toString(16).padStart(2, '0')).join(''), oldHeader.trim());
  }
  return false;
}
function constantTimeEqual(left: string, right: string) {
  if (!/^[0-9a-f]{128}$/i.test(left) || !/^[0-9a-f]{128}$/i.test(right)) return false;
  let difference = 0;
  for (let index = 0; index < 128; index += 1) difference |= left.charCodeAt(index) ^ right.charCodeAt(index);
  return difference === 0;
}

import { createHmac, timingSafeEqual } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { NextResponse, type NextRequest } from 'next/server';

export const runtime = 'nodejs';

const PROVIDERS = {
  'airtel-money': {
    method: 'airtel_money',
    secret: 'AIRTEL_MONEY_WEBHOOK_SECRET',
  },
  'tnm-mpamba': {
    method: 'tnm_mpamba',
    secret: 'TNM_MPAMBA_WEBHOOK_SECRET',
  },
} as const;

type ProviderEvent = {
  event_reference: string;
  order_reference: string;
  provider_reference: string;
  status: 'succeeded' | 'failed' | 'refunded' | 'reversed';
  amount_mwk: number;
  processing_fee_mwk?: number;
};

function isProviderEvent(value: unknown): value is ProviderEvent {
  if (!value || typeof value !== 'object') return false;
  const event = value as Record<string, unknown>;
  return typeof event.event_reference === 'string'
    && event.event_reference.length > 0 && event.event_reference.length <= 200
    && typeof event.order_reference === 'string'
    && event.order_reference.length > 0 && event.order_reference.length <= 80
    && typeof event.provider_reference === 'string'
    && event.provider_reference.length > 0 && event.provider_reference.length <= 200
    && ['succeeded', 'failed', 'refunded', 'reversed'].includes(String(event.status))
    && typeof event.amount_mwk === 'number'
    && Number.isSafeInteger(event.amount_mwk)
    && event.amount_mwk >= 0
    && (event.processing_fee_mwk === undefined
      || (typeof event.processing_fee_mwk === 'number'
        && Number.isSafeInteger(event.processing_fee_mwk)
        && event.processing_fee_mwk >= 0
        && event.processing_fee_mwk <= event.amount_mwk))
}

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ provider: string }> },
) {
  const { provider } = await context.params;
  if (!Object.hasOwn(PROVIDERS, provider)) {
    return NextResponse.json({ error: 'Unsupported payment provider' }, { status: 404 });
  }
  const config = PROVIDERS[provider as keyof typeof PROVIDERS];
  const secret = process.env[config.secret];
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!secret || !serviceKey || !supabaseUrl) {
    console.error(`Payment webhook configuration is incomplete for ${provider}`);
    return NextResponse.json({ error: 'Payment verification is not configured' }, { status: 503 });
  }

  const rawBody = await request.text();
  if (Buffer.byteLength(rawBody, 'utf8') > 65536) {
    return NextResponse.json({ error: 'Payment event is too large' }, { status: 413 });
  }
  const supplied = (request.headers.get('x-doorstep-signature') ?? '').replace(/^sha256=/i, '');
  if (!/^[a-f0-9]{64}$/i.test(supplied)) {
    return NextResponse.json({ error: 'Invalid signature' }, { status: 401 });
  }
  const expected = createHmac('sha256', secret).update(rawBody, 'utf8').digest();
  if (!timingSafeEqual(expected, Buffer.from(supplied, 'hex'))) {
    return NextResponse.json({ error: 'Invalid signature' }, { status: 401 });
  }

  let event: unknown;
  try {
    event = JSON.parse(rawBody);
  } catch {
    return NextResponse.json({ error: 'Invalid event body' }, { status: 400 });
  }
  if (!isProviderEvent(event)) {
    return NextResponse.json({ error: 'Invalid payment event' }, { status: 400 });
  }

  const adminClient = createClient(supabaseUrl, serviceKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const { data, error } = await adminClient.rpc('process_verified_payment', {
    p_method: config.method,
    p_event_reference: event.event_reference,
    p_order_reference: event.order_reference,
    p_provider_reference: event.provider_reference,
    p_status: event.status,
    p_amount_mwk: event.amount_mwk,
    p_processing_fee_mwk: event.processing_fee_mwk ?? 0,
  });
  if (error) {
    console.error(`Payment webhook rejected for ${provider}: ${error.message}`);
    return NextResponse.json({ error: 'Payment event could not be reconciled' }, { status: 422 });
  }
  return NextResponse.json({ accepted: true, processed: data });
}

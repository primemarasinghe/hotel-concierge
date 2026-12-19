import { getServerSession } from 'next-auth';
import { authOptions } from '../../../../lib/auth';

const API_BASE = process.env.API_URL || 'http://localhost:8000';
const ADMIN_TOKEN = process.env.ADMIN_TOKEN || '';

export async function POST(request) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.isAdmin) {
    return Response.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const { searchParams } = new URL(request.url);
  const slug = searchParams.get('slug');
  const ref  = searchParams.get('ref');
  if (!slug || !ref) {
    return Response.json({ error: 'Missing slug or ref' }, { status: 400 });
  }

  const formData = await request.formData();
  const upstream = `${API_BASE}/api/admin/${slug}/bookings/${ref}/receipt`;

  try {
    const res = await fetch(upstream, {
      method: 'POST',
      headers: { 'X-Admin-Token': ADMIN_TOKEN },
      body: formData,
    });
    const data = await res.text();
    return new Response(data, {
      status: res.status,
      headers: { 'Content-Type': 'application/json' },
    });
  } catch {
    return Response.json({ error: 'Backend unreachable' }, { status: 502 });
  }
}

export async function GET(request) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.isAdmin) {
    return Response.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const { searchParams } = new URL(request.url);
  const slug = searchParams.get('slug');
  const ref  = searchParams.get('ref');
  if (!slug || !ref) {
    return Response.json({ error: 'Missing slug or ref' }, { status: 400 });
  }

  const upstream = `${API_BASE}/api/admin/${slug}/bookings/${ref}/receipt`;

  try {
    const res = await fetch(upstream, {
      headers: { 'X-Admin-Token': ADMIN_TOKEN },
    });
    if (!res.ok) {
      return Response.json({ error: 'Not found' }, { status: res.status });
    }
    const data = await res.arrayBuffer();
    const contentType = res.headers.get('content-type') || 'application/octet-stream';
    const contentDisposition = res.headers.get('content-disposition') || 'inline';
    return new Response(data, {
      status: 200,
      headers: { 'Content-Type': contentType, 'Content-Disposition': contentDisposition },
    });
  } catch {
    return Response.json({ error: 'Backend unreachable' }, { status: 502 });
  }
}

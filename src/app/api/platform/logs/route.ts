import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requirePlatformAdmin } from '@/lib/platform-auth';

/** Platforma egasi amallari tarixi */
export async function GET() {
  const { error } = await requirePlatformAdmin();
  if (error) return error;
  const logs = await prisma.platformLog.findMany({ orderBy: { createdAt: 'desc' }, take: 200 });
  return NextResponse.json({ logs });
}

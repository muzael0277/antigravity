import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { audit } from '@/lib/audit';
import { DEFAULT_BODIES, DEFAULT_TITLES, DOC_KINDS, DOC_LABELS, KIND_EDITABLE, KIND_FIELDS, KIND_PAPERS, placeholdersFor, validateTemplateInput } from '@/lib/document-core';
import { getDocSettings, getTemplate } from '@/lib/document-service';
import { fail, guarded, parseKind, requireDocs } from '@/lib/document-http';

/** Barcha hujjat turlari: amaldagi (markaz tahriri yoki standart) shablon, ruxsat etilgan o'lchamlar, o'rinbosarlar */
export async function GET() {
  return guarded(async () => {
    const a = await requireDocs();
    if ('res' in a) return a.res;
    const { d } = a;
    const [settings, templates] = await Promise.all([getDocSettings(d.centerId), Promise.all(DOC_KINDS.map((k) => getTemplate(d.centerId, k)))]);
    return NextResponse.json({
      canEdit: d.admin, settings: { directorName: settings.directorName, hasLogo: !!settings.logoPath },
      kinds: DOC_KINDS.map((k, i) => ({
        kind: k, label: DOC_LABELS[k], editable: KIND_EDITABLE[k], papers: KIND_PAPERS[k], fields: KIND_FIELDS[k], placeholders: placeholdersFor(k),
        title: templates[i].title, body: templates[i].body, options: templates[i].options, custom: templates[i].custom,
        defaultTitle: DEFAULT_TITLES[k], defaultBody: DEFAULT_BODIES[k],
      })),
    });
  });
}

/** Shablonni saqlash (`settings:edit`). `reset: true` — standartga qaytarish. */
export async function PUT(req: NextRequest) {
  return guarded(async () => {
    const a = await requireDocs();
    if ('res' in a) return a.res;
    const { d } = a;
    if (!d.admin) return fail("Huquq yo'q", 403);
    const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
    const kind = parseKind(body?.kind);
    if (!kind || !body) return fail("Hujjat turi noto'g'ri", 400);
    if (body.reset === true) {
      await prisma.documentTemplate.deleteMany({ where: { centerId: d.centerId, kind } });
      audit(d.user, { section: 'settings', action: 'UPDATE', entityType: 'DocumentTemplate', entityId: kind, summary: `Hujjat shabloni standartga qaytarildi: ${DOC_LABELS[kind]}` });
      return NextResponse.json({ ok: true });
    }
    const v = validateTemplateInput(kind, body);
    if (!v.ok) return fail(v.error, 400);
    await prisma.documentTemplate.upsert({
      where: { centerId_kind: { centerId: d.centerId, kind } },
      create: { centerId: d.centerId, kind, title: v.title, body: v.body, options: v.options as never, updatedById: d.user.id },
      update: { title: v.title, body: v.body, options: v.options as never, updatedById: d.user.id },
    });
    audit(d.user, { section: 'settings', action: 'UPDATE', entityType: 'DocumentTemplate', entityId: kind, summary: `Hujjat shabloni: ${DOC_LABELS[kind]}` });
    return NextResponse.json({ ok: true });
  });
}

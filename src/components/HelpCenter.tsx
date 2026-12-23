'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, ChevronDown, Compass, LifeBuoy, Lightbulb, PlayCircle } from 'lucide-react';
import {
  HELP_CATEGORIES,
  OPEN_TOUR_EVENT,
  searchArticles,
  type HelpArticle,
  type HelpCategory,
} from '@/lib/help-content';
import PageHeader from '@/components/ui/PageHeader';
import SearchInput from '@/components/ui/SearchInput';
import Tabs from '@/components/ui/Tabs';
import EmptyState from '@/components/ui/EmptyState';
import { Card } from '@/components/ui/Card';
import Button, { buttonClass } from '@/components/ui/Button';

type Filter = 'all' | HelpCategory;

/** Yordam bo'limi: rolga mos maqolalar, qidiruv, kategoriya va ko'rsatmani qayta ochish */
export default function HelpCenter({ articles }: { articles: HelpArticle[] }) {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [openId, setOpenId] = useState<string | null>(null);

  // /dashboard/help#payment kabi havola bilan kelinsa, o'sha maqola ochiladi
  useEffect(() => {
    const t = window.setTimeout(() => {
      const id = decodeURIComponent(window.location.hash.slice(1));
      if (id && articles.some((a) => a.id === id)) {
        setOpenId(id);
        document.getElementById(`help-${id}`)?.scrollIntoView({ block: 'start' });
      }
    }, 0);
    return () => window.clearTimeout(t);
  }, [articles]);

  const categories = useMemo(
    () => HELP_CATEGORIES.filter((c) => articles.some((a) => a.category === c.key)),
    [articles]
  );

  const searching = query.trim().length > 0;
  const visible = useMemo(() => {
    const found = searchArticles(articles, query);
    // Qidiruvda kategoriya cheklovi yo'q: hamma joydan topadi
    return searching || filter === 'all' ? found : found.filter((a) => a.category === filter);
  }, [articles, query, filter, searching]);

  const tabs = [
    { value: 'all' as Filter, label: 'Hammasi', count: articles.length },
    ...categories.map((c) => ({
      value: c.key as Filter,
      label: c.label,
      count: articles.filter((a) => a.category === c.key).length,
    })),
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        icon={<LifeBuoy />}
        title="Yordam"
        description="Har bir ish qadamma-qadam. Faqat sizning rolingizga kerak qo'llanmalar ko'rsatilgan."
        actions={
          <Button variant="soft" onClick={() => window.dispatchEvent(new Event(OPEN_TOUR_EVENT))}>
            <Compass className="w-4 h-4" aria-hidden />
            Yo&apos;l-yo&apos;riqni qayta ko&apos;rish
          </Button>
        }
      />

      <div className="space-y-3">
        <SearchInput
          label="Yordamdan qidirish"
          placeholder="Masalan: chek, bot, guruh, parol"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        {!searching && categories.length > 1 && (
          <div className="relative overflow-x-auto -mx-1 px-1">
            <Tabs items={tabs} value={filter} onChange={setFilter} label="Yordam bo'limlari" idPrefix="help" />
          </div>
        )}
      </div>

      {visible.length === 0 ? (
        <EmptyState
          icon={<LifeBuoy />}
          title="Hech narsa topilmadi"
          description="Boshqa so'z bilan qidirib ko'ring yoki ekranning pastki burchagidagi AI yordamchidan so'rang."
        />
      ) : (
        <ul className="space-y-3">
          {visible.map((a) => (
            <li key={a.id} id={`help-${a.id}`} className="scroll-mt-24">
              <ArticleCard
                article={a}
                open={openId === a.id || (searching && visible.length === 1)}
                onToggle={() => setOpenId((cur) => (cur === a.id ? null : a.id))}
              />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function ArticleCard({
  article: a,
  open,
  onToggle,
}: {
  article: HelpArticle;
  open: boolean;
  onToggle: () => void;
}) {
  const panelId = `help-panel-${a.id}`;
  return (
    <Card padded={false} className="overflow-hidden">
      <h2>
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={open}
          aria-controls={panelId}
          className="w-full flex items-start gap-3 px-5 py-4 text-left hover:bg-surface-2 transition cursor-pointer"
        >
          <span className="flex-1 min-w-0">
            <span className="block font-semibold text-fg">{a.title}</span>
            <span className="block text-sm text-muted mt-0.5">{a.summary}</span>
          </span>
          {a.videoUrl && <PlayCircle className="w-5 h-5 text-primary-ink shrink-0 mt-0.5" aria-label="Video bor" />}
          <ChevronDown
            className={`w-5 h-5 text-muted shrink-0 mt-0.5 transition-transform ${open ? 'rotate-180' : ''}`}
            aria-hidden
          />
        </button>
      </h2>

      {open && (
        <div id={panelId} className="px-5 pb-5 pt-1 space-y-4 border-t border-border-subtle">
          <ol className="mt-3 space-y-2.5">
            {a.steps.map((step, i) => (
              <li key={i} className="flex gap-3 text-sm text-fg-2">
                <span
                  className="shrink-0 w-6 h-6 rounded-full bg-primary-soft text-primary-ink text-xs font-bold flex items-center justify-center"
                  aria-hidden
                >
                  {i + 1}
                </span>
                <span className="pt-0.5">{step}</span>
              </li>
            ))}
          </ol>

          {a.tips && a.tips.length > 0 && (
            <div className="p-3 rounded-xl bg-info-soft border border-info-line text-sm text-fg-2 space-y-1.5">
              {a.tips.map((tip, i) => (
                <p key={i} className="flex gap-2">
                  <Lightbulb className="w-4 h-4 text-info-ink shrink-0 mt-0.5" aria-hidden />
                  <span>{tip}</span>
                </p>
              ))}
            </div>
          )}

          {a.videoUrl && <VideoSlot url={a.videoUrl} title={a.title} />}

          {a.link && (
            <Link href={a.link.href} className={buttonClass('secondary', 'sm')}>
              {a.link.label}
              <ArrowRight className="w-3.5 h-3.5" aria-hidden />
            </Link>
          )}
        </div>
      )}
    </Card>
  );
}

/** Video qo'llanma: YouTube embed havolasi bo'lsa sahifa ichida, boshqasi yangi oynada */
function VideoSlot({ url, title }: { url: string; title: string }) {
  if (/^https:\/\/www\.youtube(-nocookie)?\.com\/embed\//.test(url)) {
    return (
      <div className="aspect-video rounded-xl overflow-hidden border border-border">
        <iframe
          src={url}
          title={`Video: ${title}`}
          className="w-full h-full"
          allow="encrypted-media; picture-in-picture"
          allowFullScreen
          loading="lazy"
        />
      </div>
    );
  }
  return (
    <a href={url} target="_blank" rel="noopener noreferrer" className={buttonClass('soft', 'sm')}>
      <PlayCircle className="w-4 h-4" aria-hidden />
      Video qo&apos;llanmani ko&apos;rish
    </a>
  );
}

'use client';

/**
 * O'quvchining to'liq profili: sarlavha (surat, ID, holat, balans), amallar paneli va 15 ta bo'lim.
 * Bo'limlar ro'yxatini server huquqqa qarab beradi (`tabs`). To'lovlar va chegirmalar bo'limlari mavjud
 * moliya kartochkasini (StudentProfile) ichiga joylab ishlatadi: hisob-kitob mantig'i takrorlanmaydi.
 */
import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import StudentProfile, { type BillingCommand } from '@/components/StudentProfile';
import Tabs, { tabId, tabPanelId } from '@/components/ui/Tabs';
import EmptyState from '@/components/ui/EmptyState';
import { Badge, StatusPill } from '@/components/ui/Badge';
import { STUDENT_TAB_LABELS, PLACEHOLDER_TABS, type StudentTab } from '@/lib/student-tabs';
import { STUDENT_STATUS_LABELS } from '@/lib/student-profile';
import { AttendanceTab, GradesTab, HomeworkTab, OnlineTestsTab } from './ProgressTabs';
import { ActivityTab, CommunicationsTab } from './LogTabs';
import DocumentsTab from './DocumentsTab';
import GroupDialogs, { type GroupDialogKind } from './GroupDialogs';
import GroupsTab from './GroupsTab';
import LoginCardDialog from './LoginCardDialog';
import NotesTab from './NotesTab';
import OverviewTab from './OverviewTab';
import StudentActions, { type StatusRequest } from './StudentActions';
import { BranchDialog, StatusDialog } from './StatusDialogs';
import { Avatar, ErrorBox, LoadingBlock, fmtMoney } from './parts';
import { STATUS_TONE, type BranchOption, type Profile } from './types';

const PREFIX = 'student-profile';

type LoadState = { profile: Profile | null; error: string; notFound: boolean } | null;

export default function StudentProfileView({
  studentId,
  branches,
  centerName,
  canManageBilling,
  canEnterOpening,
  canViewStudents,
  initialTab,
}: {
  studentId: string;
  branches: BranchOption[];
  centerName: string;
  canManageBilling: boolean;
  canEnterOpening: boolean;
  canViewStudents: boolean;
  initialTab?: StudentTab;
}) {
  const [state, setState] = useState<LoadState>(null);
  const [version, setVersion] = useState(0);
  const [selected, setSelected] = useState<StudentTab>(initialTab ?? 'overview');
  const [command, setCommand] = useState<(BillingCommand & { view: 'payments' | 'discounts' }) | null>(null);
  const [groupDialog, setGroupDialog] = useState<GroupDialogKind | null>(null);
  const [statusReq, setStatusReq] = useState<StatusRequest | null>(null);
  const [branchOpen, setBranchOpen] = useState(false);
  const [contractOpen, setContractOpen] = useState(false);
  const [cardOpen, setCardOpen] = useState(false);
  const [countOverride, setCountOverride] = useState<{ documents?: number; notes?: number }>({});

  useEffect(() => {
    let alive = true;
    fetch(`/api/students/${encodeURIComponent(studentId)}`, { cache: 'no-store' })
      .then(async (res) => {
        const data = (await res.json().catch(() => ({}))) as Profile & { error?: string };
        if (!alive) return;
        if (res.ok) setState({ profile: data, error: '', notFound: false });
        else if (res.status === 404 || res.status === 403) {
          setState({ profile: null, error: data.error || "O'quvchi topilmadi", notFound: true });
        } else setState({ profile: null, error: data.error || "Profilni yuklab bo'lmadi", notFound: false });
      })
      .catch(() => {
        if (alive) setState({ profile: null, error: 'Server bilan aloqa uzildi', notFound: false });
      });
    return () => {
      alive = false;
    };
  }, [studentId, version]);

  const reload = useCallback(() => setVersion((v) => v + 1), []);

  const profile = state?.profile ?? null;
  const tabs = profile?.tabs ?? [];
  const tab: StudentTab = tabs.includes(selected) ? selected : (tabs[0] ?? 'overview');

  const goTab = useCallback((t: StudentTab, keepCommand = false) => {
    setSelected(t);
    if (!keepCommand) setCommand(null);
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      url.searchParams.set('tab', t);
      window.history.replaceState(window.history.state, '', url);
    }
  }, []);

  if (!state) return <LoadingBlock />;
  if (!profile) {
    return (
      <div className="space-y-4">
        <BackLink canViewStudents={canViewStudents} />
        {state.notFound ? (
          <EmptyState title="O'quvchi topilmadi" description={state.error} />
        ) : (
          <ErrorBox>{state.error}</ErrorBox>
        )}
      </div>
    );
  }

  const s = profile.student;
  const counts = { ...profile.counts, ...countOverride };

  function runBilling(type: BillingCommand['type']) {
    const view = type === 'pay' ? 'payments' : 'discounts';
    setCommand((c) => ({ type, n: (c?.n ?? 0) + 1, view }));
    goTab(view, true);
  }

  const tabItems = tabs.map((value) => ({
    value,
    label: STUDENT_TAB_LABELS[value],
    count:
      value === 'groups'
        ? counts.groups
        : value === 'documents'
          ? counts.documents
          : value === 'notes'
            ? counts.notes
            : undefined,
  }));

  const placeholder = PLACEHOLDER_TABS[tab];
  const embeddedCommand = (view: 'payments' | 'discounts') => (command && command.view === view ? command : null);

  return (
    <div className="space-y-5">
      <BackLink canViewStudents={canViewStudents} />

      <header className="bg-surface border border-border rounded-2xl shadow-sm p-5 flex flex-col lg:flex-row lg:items-start justify-between gap-5">
        <div className="flex items-start gap-4 min-w-0">
          <Avatar name={s.fullName} url={s.photoUrl} size="md" />
          <div className="min-w-0">
            <h1 className="text-xl font-bold text-fg break-words">{s.fullName}</h1>
            <div className="mt-1.5 flex flex-wrap items-center gap-2">
              {s.studentCode && <Badge className="font-mono">{s.studentCode}</Badge>}
              <StatusPill tone={STATUS_TONE[s.status]}>{STUDENT_STATUS_LABELS[s.status]}</StatusPill>
              <StatusPill tone={s.isActive ? 'success' : 'danger'}>{s.isActive ? 'Hisob faol' : 'Hisob faol emas'}</StatusPill>
              {profile.balance && (
                <StatusPill tone={profile.balance.balance < 0 ? 'danger' : 'success'}>
                  {profile.balance.balance < 0
                    ? `Qarz: ${fmtMoney(-profile.balance.balance)} so'm`
                    : `Balans: ${fmtMoney(profile.balance.balance)} so'm`}
                </StatusPill>
              )}
              {s.branch && <span className="text-xs text-muted">{s.branch.name}</span>}
            </div>
            {s.tags.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {s.tags.map((t) => (
                  <Badge key={t}>{t}</Badge>
                ))}
              </div>
            )}
          </div>
        </div>
        <StudentActions
          profile={profile}
          canManageBilling={canManageBilling}
          onBilling={runBilling}
          onGroup={setGroupDialog}
          onStatus={setStatusReq}
          onBranch={() => setBranchOpen(true)}
          onContract={() => {
            if (tabs.includes('documents')) goTab('documents');
            setContractOpen(true);
          }}
          onLoginCard={() => setCardOpen(true)}
        />
      </header>

      <Tabs
        items={tabItems}
        value={tab}
        onChange={(t) => goTab(t)}
        label="O'quvchi bo'limlari"
        idPrefix={PREFIX}
        controlsPanels
      />

      <div role="tabpanel" id={tabPanelId(PREFIX, tab)} aria-labelledby={tabId(PREFIX, tab)} tabIndex={0} className="outline-none">
        {tab === 'overview' && (
          <OverviewTab
            profile={profile}
            onChanged={reload}
            onOpenTab={(t) => {
              if (tabs.includes(t)) goTab(t);
            }}
          />
        )}
        {tab === 'groups' && <GroupsTab groups={profile.groups} canEdit={profile.perms.groupsEdit} onAction={setGroupDialog} />}
        {tab === 'attendance' && <AttendanceTab studentId={s.id} />}
        {tab === 'grades' && <GradesTab studentId={s.id} />}
        {tab === 'homework' && <HomeworkTab studentId={s.id} />}
        {tab === 'online-tests' && <OnlineTestsTab studentId={s.id} />}
        {tab === 'payments' && (
          <StudentProfile
            embedded
            view="payments"
            studentId={s.id}
            canManage={canManageBilling}
            canEnterOpening={canEnterOpening}
            command={embeddedCommand('payments')}
            onChanged={reload}
          />
        )}
        {tab === 'discounts' && (
          <StudentProfile
            embedded
            view="discounts"
            studentId={s.id}
            canManage={canManageBilling}
            canEnterOpening={canEnterOpening}
            command={embeddedCommand('discounts')}
            onChanged={reload}
          />
        )}
        {tab === 'documents' && (
          <DocumentsTab
            studentId={s.id}
            centerName={centerName}
            canArchive={profile.perms.archive}
            contractOpen={contractOpen}
            onContractClose={() => setContractOpen(false)}
            onCountChange={(n) => setCountOverride((c) => (c.documents === n ? c : { ...c, documents: n }))}
          />
        )}
        {tab === 'communications' && <CommunicationsTab studentId={s.id} />}
        {tab === 'activity' && <ActivityTab studentId={s.id} />}
        {tab === 'notes' && (
          <NotesTab
            studentId={s.id}
            canEdit={profile.perms.edit}
            onCountChange={(n) => setCountOverride((c) => (c.notes === n ? c : { ...c, notes: n }))}
          />
        )}
        {placeholder && (
          <div className="bg-surface border border-border rounded-2xl shadow-sm">
            <EmptyState title={placeholder.title} description={placeholder.text} />
          </div>
        )}
      </div>

      <GroupDialogs
        kind={groupDialog}
        studentId={s.id}
        currentGroups={profile.groups}
        onClose={() => setGroupDialog(null)}
        onDone={reload}
      />
      <StatusDialog
        open={!!statusReq}
        studentId={s.id}
        current={s.status}
        presetTo={statusReq?.presetTo}
        groupCount={profile.groups.length}
        onClose={() => setStatusReq(null)}
        onDone={reload}
      />
      <BranchDialog
        open={branchOpen}
        studentId={s.id}
        currentBranchId={s.branch?.id ?? null}
        branches={branches}
        onClose={() => setBranchOpen(false)}
        onDone={reload}
      />
      <LoginCardDialog open={cardOpen} student={s} centerName={centerName} onClose={() => setCardOpen(false)} />
    </div>
  );
}

function BackLink({ canViewStudents }: { canViewStudents: boolean }) {
  return (
    <Link
      href={canViewStudents ? '/dashboard/students' : '/dashboard'}
      className="inline-flex items-center gap-1.5 text-sm text-muted hover:text-primary-ink transition"
    >
      <ArrowLeft className="w-4 h-4" aria-hidden />
      {canViewStudents ? "O'quvchilar" : 'Bosh sahifa'}
    </Link>
  );
}

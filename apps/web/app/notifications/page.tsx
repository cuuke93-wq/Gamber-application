'use client';
import Link from 'next/link';
import { RoleShell } from '@/components/role-shells';
import { Button, Card, Empty, Loading, PageHeader } from '@/components/ui';
import { post } from '@/lib/api';
import { dateTime } from '@/lib/format';
import { useApi, useRequireAuth } from '@/lib/hooks';

export default function Notifications() {
  const { ready } = useRequireAuth();
  const { data, reload } = useApi(ready ? '/notifications?pageSize=100' : null);
  if (!ready) return <Loading />;
  return (
    <RoleShell>
      <PageHeader title="Notifications" action={data?.unread > 0 && <Button variant="secondary" onClick={async () => { await post('/notifications/read', { all: true }); reload(); }}>Mark all as read</Button>} />
      {!data ? <Loading /> : !data.items.length ? <Empty title="You're all caught up" /> : (
        <Card pad={false}>
          {data.items.map((n: any) => (
            <div key={n.id} className={`flex gap-3 border-b border-chalk-200 p-4 last:border-0 dark:border-white/10 ${n.readAt ? 'opacity-70' : ''}`} onClick={() => !n.readAt && post('/notifications/read', { ids: [n.id] }).then(reload)}>
              <span className={`mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full ${n.readAt ? 'bg-transparent' : 'bg-acacia'}`} />
              <div className="min-w-0 flex-1">
                <div className="font-semibold">{n.title}</div>
                <p className="text-sm text-ink/70 dark:text-chalk/70">{n.body}</p>
                <div className="mt-1 flex gap-3 text-xs text-ink/50"><span>{dateTime(n.createdAt)}</span>{n.link && <Link href={n.link} className="link">Open →</Link>}</div>
              </div>
            </div>
          ))}
        </Card>
      )}
    </RoleShell>
  );
}

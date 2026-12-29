"use client";

import { Bell, CheckCheck, RefreshCw } from "lucide-react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import {
  useGetNotificationsQuery,
  useMarkAllNotificationsReadMutation,
  useMarkNotificationReadMutation,
} from "@/features/extended/extendedApi";
import { useToast } from "@/lib/useToast";

export default function NotificationsPage() {
  const toast = useToast();
  const { data, isLoading, refetch, isFetching } = useGetNotificationsQuery();
  const [markRead] = useMarkNotificationReadMutation();
  const [markAll] = useMarkAllNotificationsReadMutation();

  const items = data?.items ?? [];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 flex items-center gap-2">
            <Bell className="h-6 w-6 text-blue-700" /> Notifications
            {(data?.unreadCount ?? 0) > 0 && <Badge variant="info">{data?.unreadCount} unread</Badge>}
          </h1>
          <p className="text-sm text-slate-600">Real-time lead, assignment, email, and system notifications.</p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" onClick={() => refetch()} loading={isFetching}><RefreshCw className="h-4 w-4" /> Refresh</Button>
          <Button size="sm" variant="outline" onClick={async () => { await markAll(); toast.success("All notifications marked read"); }}><CheckCheck className="h-4 w-4" /> Mark all read</Button>
        </div>
      </div>

      <Card className="p-0 overflow-hidden divide-y divide-slate-100">
        {isLoading && <p className="p-6 text-center text-sm text-slate-500">Loading notifications…</p>}
        {!isLoading && items.length === 0 && <p className="p-10 text-center text-sm text-slate-500">No notifications yet.</p>}
        {items.map((n) => (
          <div key={String(n._id)} className={`flex items-start justify-between gap-4 px-5 py-3.5 text-sm ${n.isRead ? "bg-white" : "bg-blue-50/60"}`}>
            <div>
              <div className="flex items-center gap-2">
                <p className="font-semibold text-slate-900">{String(n.title)}</p>
                <Badge variant="neutral">{String(n.eventType)}</Badge>
              </div>
              <p className="mt-0.5 text-xs text-slate-700">{String(n.message)}</p>
              <p className="mt-1 text-[11px] text-slate-400">{new Date(String(n.createdAt)).toLocaleString()}</p>
            </div>
            {!n.isRead && (
              <Button size="sm" variant="outline" onClick={async () => { await markRead(String(n._id)); }}>Mark read</Button>
            )}
          </div>
        ))}
      </Card>
    </div>
  );
}

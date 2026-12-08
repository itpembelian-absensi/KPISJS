"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";

type AppNotification = {
  id: string;
  title: string;
  body: string;
  href: string;
  read: boolean;
  createdAt: string;
};

type Payload = {
  items: AppNotification[];
  unread: number;
};

export function NotificationBell() {
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<AppNotification[]>([]);
  const [unread, setUnread] = useState(0);
  const box = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    try {
      const response = await fetch("/api/notifications");
      if (!response.ok) return;
      const payload = (await response.json()) as Payload;
      setItems(payload.items ?? []);
      setUnread(payload.unread ?? 0);
    } catch {
      // lonceng tetap tampil meski koneksi sedang putus
    }
  }, []);

  useEffect(() => {
    const timer = window.setInterval(() => void load(), 20000);
    const onFocus = () => void load();
    const kickoff = window.setTimeout(() => void load(), 0);
    window.addEventListener("focus", onFocus);
    return () => {
      window.clearTimeout(kickoff);
      window.clearInterval(timer);
      window.removeEventListener("focus", onFocus);
    };
  }, [load]);

  useEffect(() => {
    if (!open) return;
    function onPointer(event: MouseEvent) {
      if (!box.current?.contains(event.target as Node)) setOpen(false);
    }
    document.addEventListener("mousedown", onPointer);
    return () => document.removeEventListener("mousedown", onPointer);
  }, [open]);

  async function mark(body: { id?: string; all?: boolean }) {
    const response = await fetch("/api/notifications", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!response.ok) return;
    const payload = (await response.json()) as Payload;
    setItems(payload.items ?? []);
    setUnread(payload.unread ?? 0);
  }

  const badge = unread > 9 ? "9+" : String(unread);

  return (
    <div ref={box} className="relative">
      <button
        type="button"
        onClick={() => {
          setOpen((value) => !value);
          void load();
        }}
        className="relative flex h-10 w-10 items-center justify-center rounded-xl border border-line bg-surface text-ink"
        aria-label={unread ? `${unread} notifikasi baru` : "Notifikasi"}
        title="Notifikasi"
      >
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" className="h-5 w-5" aria-hidden>
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth="1.8"
            d="M15 17h5l-1.4-1.4A2 2 0 0 1 18 14.2V11a6 6 0 1 0-12 0v3.2c0 .5-.2 1-.6 1.4L4 17h5m6 0a3 3 0 0 1-6 0"
          />
        </svg>
        {unread > 0 ? (
          <span className="absolute -top-1 -right-1 min-w-5 rounded-full bg-danger px-1 text-center text-[10px] font-semibold leading-5 text-white">
            {badge}
          </span>
        ) : null}
      </button>
      {open ? (
        <div className="absolute right-0 z-50 mt-2 w-[min(22rem,calc(100vw-1.5rem))] overflow-hidden rounded-xl border border-line bg-surface shadow-lg">
          <div className="flex items-center justify-between gap-3 border-b border-line px-3 py-2">
            <p className="text-sm font-semibold">Notifikasi</p>
            {unread > 0 ? (
              <button
                type="button"
                onClick={() => void mark({ all: true })}
                className="text-xs font-medium text-brand"
              >
                Tandai dibaca
              </button>
            ) : null}
          </div>
          {items.length === 0 ? (
            <p className="px-3 py-6 text-sm text-ink-muted">Belum ada notifikasi.</p>
          ) : (
            <ul className="max-h-96 overflow-y-auto">
              {items.map((item) => (
                <li key={item.id} className={item.read ? "" : "bg-brand-soft/60"}>
                  <Link
                    href={item.href || "/"}
                    onClick={() => {
                      setOpen(false);
                      if (!item.read) void mark({ id: item.id });
                    }}
                    className="block px-3 py-2.5 hover:bg-bg-elevated"
                  >
                    <p className="text-sm font-medium">{item.title}</p>
                    {item.body ? (
                      <p className="mt-0.5 line-clamp-2 text-xs text-ink-muted">{item.body}</p>
                    ) : null}
                    <p className="mt-1 text-[11px] text-ink-muted">
                      {new Date(item.createdAt).toLocaleString("id-ID")}
                    </p>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : null}
    </div>
  );
}

"use client";

import { useSearchParams } from "next/navigation";
import { FormEvent, Suspense, useState } from "react";
import { getSafeRedirect } from "@/lib/auth";

function resolveDestination(
  params: ReturnType<typeof useSearchParams>,
  fallback = "/",
): string {
  const rawNext = params.get("next");
  let target = getSafeRedirect(rawNext, fallback);

  // Jika URL saat ini di /login punya query parameter tambahan di luar 'next'
  // (misalnya efek redirect lama yang menyisakan /login?tab=lapor_wa&next=/kpi/departments)
  // dan target belum memiliki query string, gabungkan param-param tersebut ke target.
  if (target !== "/" && !target.includes("?")) {
    const extra = new URLSearchParams();
    params.forEach((value, key) => {
      if (key !== "next") {
        extra.set(key, value);
      }
    });
    const extraQuery = extra.toString();
    if (extraQuery) {
      target = `${target}?${extraQuery}`;
    }
  }

  return target;
}

function LoginForm({
  logoUrl,
  companyName,
  appTitle,
}: {
  logoUrl: string | null;
  companyName: string;
  appTitle: string;
}) {
  const params = useSearchParams();
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    const fd = new FormData(e.currentTarget);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          username: fd.get("username"),
          password: fd.get("password"),
        }),
        signal: AbortSignal.timeout(20000),
      });
      const data = (await res.json().catch(() => null)) as {
        error?: string;
        home?: string;
      } | null;
      if (!res.ok || !data || data.error) {
        setError(data?.error || "Masuk gagal. Coba sekali lagi.");
        setLoading(false);
        return;
      }
      const home = typeof data.home === "string" ? data.home : "/";
      window.location.assign(resolveDestination(params, home));
    } catch {
      setError("Server belum menjawab. Coba lagi.");
      setLoading(false);
    }
  }

  return (
    <div className="relative flex min-h-screen items-center justify-center px-4 py-10">
      <div className="panel w-full max-w-md p-6 md:p-8">
        {logoUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={logoUrl}
            alt="Logo perusahaan"
            className="mb-4 h-16 max-w-[16rem] object-contain"
          />
        ) : null}
        <p className="mono break-words text-[11px] font-semibold leading-snug tracking-wide text-brand uppercase">
          {companyName.trim() || "SJS · IT Systems"}
        </p>
        <h1
          className="mt-2 text-3xl font-semibold tracking-tight"
          style={{ fontFamily: "var(--font-accent), serif" }}
        >
          {appTitle}
        </h1>
        <p className="mt-2 text-sm text-ink-muted">
          Masuk dengan akun Anda, atau daftar jika belum punya username.
        </p>

        <form onSubmit={onSubmit} className="mt-6 space-y-4">
          <label className="block text-sm">
            <span className="text-xs tracking-wide text-ink-muted uppercase">
              Username
            </span>
            <input
              name="username"
              required
              autoComplete="username"
              className="mt-1.5 w-full rounded-xl border border-line bg-bg-elevated px-3 py-2.5 outline-none focus:border-brand"
              placeholder="username"
            />
          </label>
          <div className="block text-sm">
            <label
              htmlFor="password"
              className="text-xs tracking-wide text-ink-muted uppercase"
            >
              Password
            </label>
            <div className="relative mt-1.5">
              <input
                id="password"
                name="password"
                type={showPassword ? "text" : "password"}
                required
                autoComplete="current-password"
                className="w-full rounded-xl border border-line bg-bg-elevated py-2.5 pr-24 pl-3 outline-none focus:border-brand"
                placeholder="••••••••"
              />
              <button
                type="button"
                onClick={() => setShowPassword((open) => !open)}
                aria-pressed={showPassword}
                aria-label={
                  showPassword ? "Sembunyikan password" : "Lihat password"
                }
                className="absolute inset-y-1 right-1 rounded-lg px-2.5 text-xs font-semibold text-brand hover:bg-bg"
              >
                {showPassword ? "Sembunyi" : "Lihat"}
              </button>
            </div>
          </div>

          {error ? <p className="text-sm text-danger">{error}</p> : null}

          <button
            type="submit"
            disabled={loading}
            className="w-full rounded-xl bg-brand py-2.5 text-sm font-medium text-white hover:bg-brand-deep disabled:opacity-60"
          >
            {loading ? "Masuk..." : "Masuk"}
          </button>

          <p className="text-center text-sm">
            <a
              href={
                params.get("next")
                  ? `/login/forgot-password?next=${encodeURIComponent(params.get("next")!)}`
                  : "/login/forgot-password"
              }
              className="font-medium text-brand hover:underline"
            >
              Lupa password?
            </a>
            <span className="mx-2 text-ink-muted">·</span>
            <a
              href="/login/signup"
              className="font-medium text-brand hover:underline"
            >
              Daftar
            </a>
          </p>
        </form>
      </div>
    </div>
  );
}

export default function LoginPage({
  logoUrl,
  companyName,
  appTitle,
}: {
  logoUrl: string | null;
  companyName: string;
  appTitle: string;
}) {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center text-sm text-ink-muted">
          Memuat...
        </div>
      }
    >
      <LoginForm
        logoUrl={logoUrl}
        companyName={companyName}
        appTitle={appTitle}
      />
    </Suspense>
  );
}

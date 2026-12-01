import Link from "next/link";

/** Styled 404 (Next's default page is unstyled and offers no way back). */
export default function NotFound() {
  return (
    <main className="flex min-h-screen items-center justify-center p-6">
      <div className="w-full max-w-sm rounded-xl border bg-card p-8 text-center shadow-sm">
        <p className="font-mono text-4xl font-semibold text-muted-foreground">404</p>
        <h1 className="mt-3 text-lg font-semibold">Page not found</h1>
        <p className="mt-1 text-sm text-muted-foreground">This address does not exist in bum.pt.</p>
        <Link
          href="/dashboard"
          className="mt-6 inline-flex h-9 items-center justify-center rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary/90"
        >
          Dashboard
        </Link>
      </div>
    </main>
  );
}

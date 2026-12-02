import Link from "next/link";
import { listTargets } from "@/lib/targets";
import { loadScoreboard } from "@/lib/payback";
import { KosList } from "@/components/KosList";

export const dynamic = "force-dynamic";

export default async function Page() {
  let targets = [] as Awaited<ReturnType<typeof listTargets>>;
  let board: Awaited<ReturnType<typeof loadScoreboard>> | null = null;
  let error: string | null = null;

  try {
    [targets, board] = await Promise.all([listTargets(), loadScoreboard()]);
  } catch (err) {
    // The details (host names, SQL) stay in the server log, not on a public page.
    console.error("[page]", err);
    error = "The list could not be loaded right now. Try again in a minute.";
  }

  return (
    <main style={{ minHeight: "100vh", padding: "clamp(20px, 4vw, 32px) clamp(16px, 3.5vw, 28px) 56px" }}>
      <div style={{ maxWidth: 1304, margin: "0 auto" }}>
        {error ? (
          <p style={{ color: "var(--danger)", fontFamily: "var(--mono)", fontSize: 13 }}>
            {error}
          </p>
        ) : (
          <KosList targets={targets} board={board} />
        )}
        <footer style={{
          marginTop: 40, display: "flex", gap: 16, justifyContent: "center",
          fontFamily: "var(--mono)", fontSize: 11, letterSpacing: "0.1em", textTransform: "uppercase",
        }}>
          <Link href="/terms" style={{ color: "var(--muted)" }}>Terms</Link>
          <Link href="/privacy" style={{ color: "var(--muted)" }}>Privacy</Link>
        </footer>
      </div>
    </main>
  );
}

import type { Scoreboard } from "@goopkos/core";

const GREEN = "#7dff3a";

function ago(unix: number): string {
  const s = Math.max(0, Math.floor(Date.now() / 1000) - unix);
  if (s < 3600) return `${Math.max(1, Math.floor(s / 60))}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
}

const card = {
  flex: "1 1 340px", minWidth: 0, background: "var(--raised)",
  border: "1px solid var(--line)", borderRadius: 7, padding: "18px 20px",
  display: "flex", flexDirection: "column", gap: 12,
} as const;

const micro = {
  fontFamily: "var(--mono)", fontSize: 10.5, letterSpacing: "0.14em",
  textTransform: "uppercase", color: "var(--muted)",
} as const;

/** The game: who got payback, how many points, and the latest kills on the Horde. */
export function Payback({ board }: { board: Scoreboard }) {
  const empty = board.feed.length === 0;
  const top = board.avengers.slice(0, 5);
  const feed = board.feed.slice(0, 6);

  return (
    <section style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <div style={{ display: "flex", alignItems: "baseline", gap: 12 }}>
        <h2 className="micro" style={{ margin: 0, color: GREEN }}>Payback</h2>
        <span style={{ flex: 1, height: 1, background: `linear-gradient(90deg, ${GREEN}, transparent)`, opacity: 0.5 }} />
        <span title="Our kills on them / their kills on us, across everyone" style={{ ...micro, whiteSpace: "nowrap" }}>
          crew {board.ours}/{board.theirs}
        </span>
      </div>

      {empty ? (
        <p style={{ margin: 0, fontSize: 13.5, color: "var(--muted)", lineHeight: 1.55 }}>
          Nobody has gotten anyone back yet. Every kill on one of us puts them on the board at 0/1.
          Kill them back and you collect the bounty: <b>1 + their kills − ours</b>, so someone at
          0/5 pays 6 and someone we are already 10/2 on pays 1.
        </p>
      ) : (
        <div style={{ display: "flex", flexWrap: "wrap", gap: 14 }}>
          <div style={card}>
            <span style={micro}>Top avengers</span>
            <ol style={{ margin: 0, padding: 0, listStyle: "none", display: "flex", flexDirection: "column", gap: 9 }}>
              {top.map((a, i) => (
                <li key={a.name} style={{ display: "flex", alignItems: "baseline", gap: 10, minWidth: 0 }}>
                  <span style={{ fontFamily: "var(--mono)", fontSize: 11, color: "var(--dim)", width: 18 }}>
                    {i + 1}
                  </span>
                  <span style={{
                    flex: 1, minWidth: 0, fontFamily: "var(--display)", fontSize: 15, fontWeight: 600,
                    overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap",
                  }}>
                    {a.name}
                  </span>
                  <span style={{ ...micro, whiteSpace: "nowrap" }}>
                    {a.kills} kill{a.kills === 1 ? "" : "s"}
                  </span>
                  <span style={{
                    fontFamily: "var(--mono)", fontSize: 14, fontWeight: 600, color: GREEN,
                    minWidth: 44, textAlign: "right", fontVariantNumeric: "tabular-nums",
                  }}>
                    {a.points} pt{a.points === 1 ? "" : "s"}
                  </span>
                </li>
              ))}
            </ol>
          </div>

          <div style={card}>
            <span style={micro}>Latest payback</span>
            <ul style={{ margin: 0, padding: 0, listStyle: "none", display: "flex", flexDirection: "column", gap: 9 }}>
              {feed.map((f, i) => (
                <li key={`${f.at}-${f.by}-${f.target}-${i}`} style={{
                  display: "flex", alignItems: "baseline", gap: 8, minWidth: 0, fontSize: 13.5,
                }}>
                  <span aria-hidden="true">🗡</span>
                  <span style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                    <b style={{ color: GREEN, fontWeight: 600 }}>{f.by}</b> got{" "}
                    <b style={{ fontWeight: 600 }}>{f.target}</b>
                    <span style={{ color: "var(--dim)" }}> · {f.ours}/{f.theirs}</span>
                  </span>
                  <span style={{ fontFamily: "var(--mono)", fontSize: 12, color: "var(--accent-3)", whiteSpace: "nowrap" }}>
                    +{f.points}
                  </span>
                  <span suppressHydrationWarning style={{ fontFamily: "var(--mono)", fontSize: 11, color: "var(--dim)", whiteSpace: "nowrap" }}>
                    {ago(f.at)}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </section>
  );
}

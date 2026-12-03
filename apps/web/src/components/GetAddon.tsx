"use client";

import { useEffect, useState } from "react";
import { inDiscord, openExternal } from "@/components/DiscordActivity";
import { ADDON_VERSION } from "@/lib/addonVersion";

// Absolute, because inside Discord the page runs on discordsays.com and the
// download has to open in the viewer's own browser.
const SITE = process.env.NEXT_PUBLIC_SITE_URL || "https://goop-kos.vercel.app";
const ZIP = "/GoopKOS.zip";

const step: React.CSSProperties = { margin: 0, fontSize: 14, lineHeight: 1.6, color: "var(--text-2)" };
const code: React.CSSProperties = {
  fontFamily: "var(--mono)", fontSize: 12.5, color: "var(--accent-2)",
  background: "var(--field)", border: "1px solid var(--field-line)", borderRadius: 4, padding: "1px 6px", overflowWrap: "anywhere",
};

// The program downloads, one per OS. /api/helper/download says which exist on
// the newest GitHub release, so this turns on by itself after a release.
const OSES = [
  { key: "win", label: "Windows" },
  { key: "mac", label: "Mac" },
] as const;
type OsKey = (typeof OSES)[number]["key"];

const secondary: React.CSSProperties = {
  background: "transparent", color: "var(--accent-2)", border: "1px solid var(--accent-2)", boxShadow: "none",
};

const option: React.CSSProperties = {
  display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 10,
  background: "var(--field)", border: "1px solid var(--field-line)", borderRadius: 7, padding: "14px 16px",
};
const primary: React.CSSProperties = {
  background: "var(--accent-2)", color: "#00141a", textDecoration: "none",
  borderRadius: 6, fontSize: 13, fontWeight: 600, padding: "8px 16px",
  boxShadow: "var(--glow-2)",
};
const heading: React.CSSProperties = { margin: 0, fontSize: 16, fontWeight: 600, color: "var(--text)" };
const steps: React.CSSProperties = {
  ...step, paddingLeft: 20, display: "flex", flexDirection: "column", gap: 8,
};

// The last install step is the same either way.
const TICK = (
  <>Start WoW. At character select, click <strong>AddOns</strong> and make sure <strong>GoopKOS</strong> is ticked.</>
);

/** Download choices and install steps for friends who don't have the addon yet. */
export function GetAddon({ onClose }: { onClose: () => void }) {
  const [downloads, setDownloads] = useState<Record<OsKey, boolean> | null>(null);
  const [mine, setMine] = useState<OsKey | null>(null);
  const [link, setLink] = useState<string | null>(null); // the download Discord was asked to open

  useEffect(() => {
    setMine(/Mac/i.test(navigator.userAgent) ? "mac" : "win");
    fetch("/api/helper/download")
      .then((r) => (r.ok ? r.json() : { win: false, mac: false }))
      .then((j) => setDownloads({ win: !!j.win, mac: !!j.mac }))
      .catch(() => setDownloads({ win: false, mac: false }));
  }, []);

  function open(e: React.MouseEvent<HTMLAnchorElement>, path: string) {
    // Decide now: preventDefault after an await would be too late.
    if (!inDiscord()) return;
    e.preventDefault();
    // Discord can refuse or ignore this without telling us, so show the link too.
    setLink(SITE + path);
    openExternal(SITE + path).catch((err) => console.error("[addon] open link failed", err));
  }

  return (
    <section
      style={{
        background: "var(--raised)", border: "1px solid var(--line)",
        borderLeft: "3px solid var(--accent-2)", borderRadius: 7, padding: "18px 20px",
        display: "flex", flexDirection: "column", gap: 14,
        boxShadow: "-6px 0 22px -12px var(--accent-2)",
      }}
    >
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
        <h2 className="micro" style={{ margin: 0, color: "var(--accent-2)" }}>Get GoopKOS</h2>
        <button type="button" onClick={onClose} style={{
          background: "transparent", border: "1px solid var(--field-line)", color: "var(--text-2)",
          borderRadius: 6, fontFamily: "var(--body)", fontSize: 13, padding: "8px 14px", cursor: "pointer",
        }}>
          Close
        </button>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))", gap: 12 }}>
        <div style={option}>
          <h3 style={heading}>GoopKOS app <span style={{ color: "var(--accent)", fontWeight: 500 }}>(best for most people)</span></h3>
          <p style={step}>
            <strong>Pick this if</strong> you want the addon installed and updated for you, and your list synced with
            the website and Discord. It comes with the addon, so it&apos;s the only download you need.
          </p>
          {downloads === null ? (
            <span style={{ ...primary, opacity: 0.45 }}>Checking...</span>
          ) : !downloads.win && !downloads.mac ? (
            <span style={{ ...primary, opacity: 0.45, cursor: "not-allowed" }}>Coming soon</span>
          ) : (
            <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
              {OSES.filter((o) => downloads[o.key]).map((o) => (
                <a
                  key={o.key}
                  href={`/api/helper/download?os=${o.key}`}
                  onClick={(e) => open(e, `/api/helper/download?os=${o.key}`)}
                  style={{ ...primary, ...(o.key !== mine ? secondary : null) }}
                >
                  Download for {o.label}
                </a>
              ))}
            </div>
          )}
          <p style={{ ...step, fontSize: 13, borderLeft: "2px solid var(--accent-3)", paddingLeft: 12 }}>
            <strong>Expect a security warning.</strong> Windows and macOS are overly cautious about apps from small
            developers who haven&apos;t paid for a certificate. It doesn&apos;t mean they found a problem with GoopKOS.
            The steps below get you past it, and the code is public on GitHub (HeatMarie/goopKOS).
          </p>
          <ol style={steps}>
            {mine === "mac" ? (
              <>
                <li>Open the file you downloaded and drag GoopKOS to <strong>Applications</strong>. Then open it.</li>
                <li>
                  If your Mac blocks it, go to <strong>System Settings → Privacy &amp; Security</strong> and press{" "}
                  <strong>Open Anyway</strong>.
                </li>
              </>
            ) : (
              <>
                <li>
                  Open <span style={code}>GoopKOS-Setup.exe</span>. If your browser warns about the download, choose{" "}
                  <strong>Keep</strong>.
                </li>
                <li>
                  If you see &ldquo;Windows protected your PC&rdquo;, click <strong>More info</strong>, then{" "}
                  <strong>Run anyway</strong>.
                </li>
              </>
            )}
            <li>GoopKOS finds WoW and installs the addon. If it can&apos;t find WoW, press <strong>Choose folder</strong>.</li>
            <li>{TICK}</li>
            <li>Leave it running while you play. Type <span style={code}>/reload</span> in game to load the latest list.</li>
          </ol>
          <p style={step}><strong>Updates:</strong> GoopKOS tells you when there&apos;s a new addon. Press <strong>Update addon</strong>.</p>
        </div>

        <div style={option}>
          <h3 style={heading}>Just the addon</h3>
          <p style={step}>
            <strong>Pick this if</strong> you don&apos;t want another program on your computer. You still share the list
            in game with friends who are online when you are, but your game won&apos;t sync with the website or Discord.
          </p>
          <a href={ZIP} download onClick={(e) => open(e, ZIP)} style={{ ...primary, ...secondary }}>
            Download addon {ADDON_VERSION}
          </a>
          <ol style={steps}>
            <li>Close WoW.</li>
            <li>
              Unzip the file into <span style={code}>World of Warcraft\_forever_\Interface\AddOns</span>. You should end
              up with <span style={code}>AddOns\GoopKOS\GoopKOS.toc</span>, not a GoopKOS folder inside another one.
            </li>
            <li>{TICK}</li>
          </ol>
          <p style={step}>
            <strong>Updates:</strong> do the same steps again and replace the old files. Your list is kept. The addon
            tells you in chat when a friend has a newer version.
          </p>
        </div>
      </div>

      {link && (
        <label role="status" style={{ ...step, display: "flex", flexDirection: "column", gap: 8 }}>
          Discord should open your browser to download it. Nothing happened? Copy this link into your browser:
          <input readOnly value={link} onFocus={(e) => e.target.select()} style={{ ...code, padding: "8px 10px", width: "100%" }} />
        </label>
      )}

      <div style={{ display: "flex", flexDirection: "column", gap: 6, borderTop: "1px solid var(--line-soft)", paddingTop: 12 }}>
        <span className="micro">Using it</span>
        <p style={step}>
          Set a key first: <strong>Esc → Options → Keybindings → AddOns → GoopKOS → “Goop my target (KOS)”</strong>. Or
          make a macro with <span style={code}>/kos</span> and drag it to your bar.
        </p>
        <p style={step}>Target an enemy player and press your key: they go on everyone&apos;s list.</p>
        <p style={step}>Die to someone? A window pops up with enemies you just saw. Click your killer.</p>
        <p style={step}>
          <span style={code}>/kos recent</span> shows enemies you&apos;ve seen lately.{" "}
          <span style={code}>/kos add &quot;First Last&quot; why</span> adds someone by name.
        </p>
        <p style={step}>
          Got one of them back? Kill someone on the list and a <strong>Revenge?</strong> box pops up, or target
          their body and type <span style={code}>/kos revenge</span>. <span style={code}>/kos list</span> shows
          who&apos;s on it.
        </p>
        <p style={step}>
          It&apos;s a game: every enemy has a score, <strong>us/them</strong>. Someone kills you, they&apos;re 0/1.
          Get them back and it&apos;s 1/1. The five most dangerous enemies are <strong>Most Wanted</strong> and
          carry a bounty (the more dangerous, the bigger); getting anyone else pays 5 points.{" "}
          <span style={code}>/kos score</span> shows the leaderboard, and{" "}
          <span style={code}>/kos help</span> lists every command.
        </p>
        <p style={step}>Anyone on the list gets an orange <strong>[KOS]</strong> tag over their nameplate. It syncs with everyone else running it.</p>
      </div>
    </section>
  );
}

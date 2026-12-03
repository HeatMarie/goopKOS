// Builds the GoopKOS program for THIS computer's OS: bundles the TypeScript,
// then electron-builder wraps it into an installer.
//
//   pnpm helper:build   -> dist/helper/GoopKOS-Setup.exe, or the Mac .dmg
//
// The program without its installer is in dist/helper/win-unpacked, for trying it.
import { copyFileSync, cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { build as bundle } from "esbuild";
import { build as pack } from "electron-builder";

const src = "apps/helper";
const stage = "dist/helper-build";
const pkg = JSON.parse(readFileSync(join(src, "package.json"), "utf8"));
rmSync(stage, { recursive: true, force: true });
rmSync("dist/helper", { recursive: true, force: true });
mkdirSync(stage, { recursive: true });

const common = { bundle: true, logLevel: "warning", target: "es2023" };
const node = { ...common, platform: "node", format: "cjs", external: ["electron"] };
await bundle({ ...node, entryPoints: [join(src, "src/main.ts")], outfile: join(stage, "main.js") });
await bundle({ ...node, entryPoints: [join(src, "src/preload.ts")], outfile: join(stage, "preload.js") });
await bundle({ ...common, platform: "browser", entryPoints: [join(src, "ui/renderer.ts")], outfile: join(stage, "renderer.js") });
copyFileSync(join(src, "ui/index.html"), join(stage, "index.html"));
// The css names its fonts and picture; they are copied in next to it.
copyFileSync(join(src, "ui/app.css"), join(stage, "app.css"));
cpSync(join(src, "assets"), stage, { recursive: true });
copyFileSync("apps/web/public/night-city.jpg", join(stage, "night-city.jpg"));

writeFileSync(
  join(stage, "package.json"),
  JSON.stringify({ name: "goopkos", version: pkg.version, description: "GoopKOS", author: "GoopKOS", main: "main.js" }),
);

await pack({
  projectDir: resolve(stage),
  publish: "never", // the GitHub workflow attaches the files to the release
  config: {
    appId: "app.goopkos.desktop",
    productName: "GoopKOS",
    electronVersion: pkg.devDependencies.electron,
    electronLanguages: ["en", "en-US"],
    npmRebuild: false,
    directories: { output: resolve("dist/helper") },
    icon: resolve(src, "assets/icon.png"),
    // Where installed copies look for a newer version of the program.
    publish: { provider: "generic", url: "https://github.com/HeatMarie/goopKOS/releases/latest/download" },
    win: { target: "nsis" },
    nsis: { artifactName: "GoopKOS-Setup.${ext}" },
    mac: { target: ["dmg", "zip"], identity: "-", artifactName: "GoopKOS-mac-${arch}.${ext}", category: "public.app-category.games" },
  },
});

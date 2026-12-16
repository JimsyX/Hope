// Test de fumée du desktop : lance l'application construite (`pnpm build:check`) en mode
// vérification. L'interface démarre, charge ses modules via la base locale, puis l'application
// se ferme d'elle-même : code 0 si tout est en ordre.
// Sous Linux sans écran : xvfb-run -a pnpm --filter @eco/forge-desktop smoke
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const exe = join(root, 'src-tauri', 'target', 'debug', process.platform === 'win32' ? 'forge-desktop.exe' : 'forge-desktop');
// Sous Linux, données dans un dossier temporaire : vos vraies données ne sont jamais touchées.
const data = mkdtempSync(join(tmpdir(), 'forge-smoke-'));
const env = { ...process.env, FORGE_SMOKE: '1', XDG_DATA_HOME: data };

const child = spawn(exe, [], { env, stdio: ['ignore', 'pipe', 'inherit'] });
let report = '';
child.stdout.on('data', (d) => {
  report += d;
  process.stdout.write(d);
});
child.on('error', (e) => {
  console.error(`Impossible de lancer ${exe} : ${e.message}`);
  process.exitCode = 1;
});
child.on('exit', (code) => {
  rmSync(data, { recursive: true, force: true });
  const ok = code === 0 && report.includes('FORGE_SMOKE');
  console.log(ok ? '✅ Forge desktop démarre correctement.' : `❌ Échec du test de fumée (code ${code}).`);
  process.exitCode = ok ? 0 : 1;
});

import { exec } from 'node:child_process';

const targetUrl = 'http://localhost:3001';
const probeUrl = `${targetUrl}/login`;
const maxAttempts = 60;

async function waitAndOpen() {
  for (let i = 0; i < maxAttempts; i++) {
    try {
      const res = await fetch(probeUrl, { method: 'GET', redirect: 'manual' });
      if (res.status >= 200 && res.status < 500) {
        exec(`cmd /c start "" "${targetUrl}"`);
        return;
      }
    } catch {
      // Server not ready yet
    }
    await new Promise((r) => setTimeout(r, 300));
  }
}

waitAndOpen();

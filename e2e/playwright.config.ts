import { defineConfig, devices } from '@playwright/test';
const phase = process.env.PHASE || 'mock';
export default defineConfig({
  testDir: './tests',
  testMatch: phase === 'mock' ? 'mock/**/*.spec.ts' : phase === 'real' ? 'real/**/*.spec.ts' : '**/*.spec.ts',
  testIgnore: phase === 'backend' ? 'real/**' : undefined,   // real services only in phase "real"
  timeout: 30_000,
  workers: phase === 'mock' ? undefined : 1,   // backend tests share one database
  retries: process.env.CI ? 1 : 0,
  reporter: [['list'], ['html', { outputFolder: 'report', open: 'never' }]],
  use: { baseURL: process.env.BASE_URL || 'http://localhost:8080', trace: 'retain-on-failure', screenshot: 'only-on-failure' },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] }, grepInvert: /@mobile/ },
    { name: 'iphone', use: { ...devices['iPhone 13'] }, grep: /@mobile/ },
  ],
});

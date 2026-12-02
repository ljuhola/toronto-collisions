import { defineConfig, devices } from '@playwright/test';
export default defineConfig({
  testDir: '.', testMatch: '*.spec.mjs', timeout: 60_000, retries: 0, workers: 1,
  use: { baseURL: 'http://127.0.0.1:8123', trace: 'retain-on-failure', launchOptions: { args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] } },
  webServer: { command: 'node server.mjs', url: 'http://127.0.0.1:8123/index.html', reuseExistingServer: true },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 800 } } },
    { name: 'mobile', use: { ...devices['Pixel 7'] } },
    { name: 'safari', use: { ...devices['Desktop Safari'], viewport: { width: 1280, height: 800 }, launchOptions: {} } },
    { name: 'iphone', use: { ...devices['iPhone 14'], launchOptions: {} } },
  ],
});

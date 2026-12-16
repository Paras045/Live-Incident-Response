export const TEST_CONFIG = {
  baseUrl: 'http://localhost:4010',
  dashboardUrl: 'http://localhost:4010',
  timeout: 30000,
  browserLaunchOptions: {
    args: ['--use-gl=angle', '--use-angle=swiftshader', '--disable-webgl', '--disable-gpu'],
    headless: true,
  },
};

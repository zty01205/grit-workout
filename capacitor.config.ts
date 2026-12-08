import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'io.github.zty01205.grit',
  appName: 'GRIT',
  webDir: 'dist',
  backgroundColor: '#09090B',
  android: {
    backgroundColor: '#09090B',
    allowMixedContent: false
  }
};

export default config;

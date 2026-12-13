import { defineConfig, type Plugin } from 'vite';

type TargetPlatform = 'gh' | 'poki' | 'cg' | 'mock';

function resolveTarget(raw?: string): TargetPlatform {
  if (raw === 'gh' || raw === 'poki' || raw === 'cg') {
    return raw;
  }
  return 'mock';
}

function portalSdkPlugin(target: TargetPlatform): Plugin {
  return {
    name: 'portal-sdk-injector',
    transformIndexHtml(html) {
      if (target === 'poki') {
        return html.replace(
          '<!--PORTAL_SDK_SCRIPT-->',
          '<script src="https://game-cdn.poki.com/scripts/v2/poki-sdk.js"></script>'
        );
      }
      if (target === 'cg') {
        return html.replace(
          '<!--PORTAL_SDK_SCRIPT-->',
          '<script src="https://sdk.crazygames.com/crazygames-sdk-v3.js"></script>'
        );
      }
      return html.replace('<!--PORTAL_SDK_SCRIPT-->', '');
    }
  };
}

export default defineConfig(() => {
  const target = resolveTarget(process.env.VITE_TARGET);
  const outDirMap: Record<TargetPlatform, string> = {
    mock: 'dist',
    gh: 'dist',
    poki: 'dist-poki',
    cg: 'dist-cg'
  };

  return {
    base: './',
    define: {
      __BUILD_TARGET__: JSON.stringify(target)
    },
    plugins: [portalSdkPlugin(target)],
    build: {
      outDir: outDirMap[target],
      emptyOutDir: true,
      target: 'es2020',
      minify: 'esbuild',
      sourcemap: false,
      assetsInlineLimit: 0
    },
    server: {
      host: '127.0.0.1',
      port: 5173,
      strictPort: true
    }
  };
});

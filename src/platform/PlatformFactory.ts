import type { PlatformAdapter } from './PlatformAdapter';
import { MockAdapter } from './adapters/MockAdapter';
import { PokiAdapter } from './adapters/PokiAdapter';
import { CrazyGamesAdapter } from './adapters/CrazyGamesAdapter';

export function createPlatformAdapter(): PlatformAdapter {
  switch (__BUILD_TARGET__) {
    case 'poki':
      return new PokiAdapter();
    case 'cg':
      return new CrazyGamesAdapter();
    case 'gh':
      return new MockAdapter('gh');
    default:
      return new MockAdapter('mock');
  }
}

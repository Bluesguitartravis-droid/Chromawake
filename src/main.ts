import { assetRegistry } from './assets/registry';
import { soundManager } from './audio';
import { Game3D } from './Game3D';
import { ModelLibrary } from './systems/ModelLibrary';

async function boot(): Promise<void> {
  if (document.fonts?.ready) {
    try {
      await Promise.race([
        document.fonts.ready,
        new Promise((resolve) => setTimeout(resolve, 600)),
      ]);
    } catch {
      // Proceed if font loading times out
    }
  }

  const canvas = document.getElementById('game-canvas') as HTMLCanvasElement | null;
  if (!canvas) {
    throw new Error('Missing #game-canvas element');
  }

  const models = new ModelLibrary();
  await Promise.all([models.loadAll(), assetRegistry.load()]);
  soundManager.registerCues(assetRegistry.registry.sfx);
  soundManager.registerLoops(assetRegistry.registry.loops);

  const game = new Game3D(canvas, models);
  game.startLoop();
}

void boot();

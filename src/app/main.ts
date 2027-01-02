// The overlay's stylesheets, in cascade order: the page and stage, the buttons, the HUD, its callouts, then the screens.
import './styles.css';
import './buttons.css';
import './hud/hud.css';
import './hud/callouts.css';
import './screens/screens.css';
import './screens/campaign.css';
import './screens/loadout.css';
import './screens/rewards.css';
import { Game } from './Game';
import { prewarmCallouts } from './hud/prewarm';
import { authoredEntry, readLibrary, validateWorld, type AuthoredWorld } from '../content/authoredWorlds';
import { Campaign } from '../content/campaign';
import { buildCampaign, loadFileWorlds } from '../content/fileWorlds';
import { parseLaunchOptions } from './launchOptions';

function fatal(root: HTMLElement | null, message: string): void {
  if (!root) return;
  const box = document.createElement('div');
  box.className = 'fatal visible';
  const title = document.createElement('h2');
  title.textContent = 'Refrakt could not start';
  const body = document.createElement('p');
  body.textContent = message;
  box.append(title, body);
  root.replaceChildren(box);
}

async function boot(): Promise<void> {
  const canvas = document.getElementById('game');
  const uiRoot = document.getElementById('ui');
  try {
    if (!(canvas instanceof HTMLCanvasElement) || !uiRoot)
      throw new Error('Page is missing the game canvas or UI root.');
    if (window.parent !== window && new URLSearchParams(location.search).has('editorReplay')) {
      const { replayView } = await import('./ReplayView');
      replayView(canvas, uiRoot);
      return;
    }
    // The callouts' unseen first run (prewarmCallouts) needs only the page: start it now, so the browser builds their
    // GPU programs while the worlds download rather than alongside the scene's shaders.
    const callouts = prewarmCallouts(uiRoot);
    // Under `npm run dev` debug mode is on by default (launchOptions.ts).
    const options = parseLaunchOptions(location.search, import.meta.env.DEV);
    let campaign: Campaign;
    if (options.editorPreview) {
      // The editor's test play: just the world being edited.
      const preview = validateWorld(JSON.parse(sessionStorage.getItem('refrakt.editor-preview') ?? 'null'));
      campaign = new Campaign([authoredEntry(preview)]);
    } else {
      const files = await loadFileWorlds(new URL('./worlds/', document.baseURI));
      if (files.warnings.length) console.warn('Some world files could not load:', files.warnings);
      let saved: AuthoredWorld[] = [];
      try {
        const library = readLibrary(localStorage);
        saved = library.worlds;
        if (library.warnings.length) console.warn('Some saved worlds could not load:', library.warnings);
      } catch (error) {
        console.warn('Browser saves unavailable; project worlds remain playable.', error);
      }
      campaign = buildCampaign(files.worlds, saved);
    }
    // Each world's uploaded background loads when the world is first shown (BackdropCache).
    const game = new Game(canvas, uiRoot, campaign, options, callouts);
    await game.ready;
    game.start();
  } catch (err) {
    console.error(err);
    fatal(uiRoot, err instanceof Error ? err.message : String(err));
  }
}

void boot();

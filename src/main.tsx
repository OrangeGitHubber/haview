import { render } from 'preact';
import { App } from './app';
import { fetchServerConfig } from './lib/config';
import { getConnection } from './lib/ha/connection';
import { initProfiles } from './lib/settings';
import { startSharedPills } from './lib/sharedPills';
import { startVersionWatch } from './lib/version';
import { loadPinInfo } from './lib/pin';
import './styles/fonts.css';
import './styles/theme.css';
import './styles/base.css';
import './styles/envview.css';
import './styles/round.css';

// ask the container whether it's configured, then load the shared profile and
// connect to HA through the proxy
fetchServerConfig().then((cfg) => {
  initProfiles().catch(() => {
    /* offline — the localStorage cache in the settings signal is used */
  });
  if (cfg.configured) {
    getConnection().catch(() => {
      /* auth-failed is reflected in connectionStatus; App routes to setup */
    });
  }
});

startVersionWatch();
// whether changes need the PIN; checked again now and then (it can change on another screen)
void loadPinInfo();
setInterval(() => void loadPinInfo(), 5 * 60_000);
startSharedPills();

render(<App />, document.getElementById('app')!);

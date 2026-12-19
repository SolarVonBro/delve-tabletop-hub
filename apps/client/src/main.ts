import { createApp } from 'vue';
import App from './App.vue';
import './styles/tokens.css';

/**
 * Google sign-in for Delve returns to this page inside the popup (`?delve-auth=1`): hand the redirect URL
 * to the opener and close, without booting the whole tabletop in the popup.
 */
function handleDelveAuthPopup(): boolean {
  const params = new URLSearchParams(window.location.search);
  if (params.get('delve-auth') !== '1' || !window.opener) return false;
  (window.opener as Window).postMessage(
    { type: 'delve-auth', url: window.location.href },
    window.location.origin,
  );
  window.close();
  return true;
}

if (!handleDelveAuthPopup()) {
  createApp(App).mount('#app');
}

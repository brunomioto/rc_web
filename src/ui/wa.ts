// Web Awesome: the form controls of the UI. Only the components used are registered;
// their theme tokens are mapped to ours in styles.css (section "Web Awesome").
import '@awesome.me/webawesome/dist/styles/themes/default.css';
import '@awesome.me/webawesome/dist/components/button/button.js';
import '@awesome.me/webawesome/dist/components/checkbox/checkbox.js';
import '@awesome.me/webawesome/dist/components/input/input.js';
import '@awesome.me/webawesome/dist/components/option/option.js';
import '@awesome.me/webawesome/dist/components/select/select.js';
import '@awesome.me/webawesome/dist/components/slider/slider.js';
import '@awesome.me/webawesome/dist/components/textarea/textarea.js';

/** Web Awesome switches to dark with a class, not with the media query: follow the system setting. */
const dark = matchMedia('(prefers-color-scheme: dark)');
const sync = () => document.documentElement.classList.toggle('wa-dark', dark.matches);
sync();
dark.addEventListener('change', sync);

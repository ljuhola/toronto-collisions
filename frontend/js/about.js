// About page: the optional contact line. Shown only when CONTACT_EMAIL (js/config.js) holds an address; otherwise the page has no contact line at all.
import { contactEmail } from './config.js';

const email = contactEmail();
const el = document.getElementById('contact');
if (el && email) {
  const a = document.createElement('a');
  a.href = `mailto:${email}`; a.textContent = email;                    // textContent and an attribute: never innerHTML: escape or set as text
  el.append('Contact: ', a);
  el.hidden = false;
}

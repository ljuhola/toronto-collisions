// About page: the optional "Contact" section. Shown only when CONTACT_EMAIL (js/config.js) holds an address; otherwise the page has no contact section at all.
// The address is plain text, written with "(a)" instead of "@" so that harvesters do not find it; there is no mailto link.
import { contactEmail } from './config.js';

const email = contactEmail();
const el = document.getElementById('contact');
if (el && email) {
  el.textContent = `Questions or corrections? Write to ${email}.`;           // textContent: never innerHTML
  document.getElementById('contact-section').hidden = false;
}

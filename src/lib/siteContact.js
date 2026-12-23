// Contact details shown on the Contact page. Set these at build time (see .env.example); anything left empty is simply not shown.
const env = import.meta.env || {};
export const CONTACT = {
  email: env.VITE_CONTACT_EMAIL || '',
  phone: env.VITE_CONTACT_PHONE || '',
  address: env.VITE_CONTACT_ADDRESS || '',
  hours: env.VITE_CONTACT_HOURS || ''
};
export const hasContact = () => Object.values(CONTACT).some(Boolean);
